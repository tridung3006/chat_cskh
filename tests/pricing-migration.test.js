import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-studio-pricing-migration-'));
process.env.DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';
process.env.ENCRYPTION_KEY = 'pricing-migration-encryption-key-0123456789abcdef0123456789abcdef';
process.env.ADMIN_EMAIL = 'migration@test.local';
process.env.ADMIN_PASSWORD = 'MigrationPass!2345';
process.env.AUTO_MIGRATE_LEGACY = 'false';
const { db, initializeDatabase } = await import('../server/db.js');
after(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {} });

test('startup migrates only untouched built-in DeepSeek prices and repairs matching historical estimates once', () => {
  const oldChat = { input: 0.27, output: 1.10 };
  const oldReasoner = { input: 0.55, output: 2.19 };
  db.prepare(`UPDATE model_pricing SET input_per_million = ?, output_per_million = ?, cached_input_per_million = NULL,
      offpeak_input_per_million = NULL, offpeak_cached_input_per_million = NULL, offpeak_output_per_million = NULL WHERE model_pattern = ?`)
    .run(oldChat.input, oldChat.output, 'deepseek-chat');
  // A legacy row customized by an admin must not be overwritten or back-repriced.
  db.prepare(`UPDATE model_pricing SET input_per_million = ?, output_per_million = ?, cached_input_per_million = NULL,
      offpeak_input_per_million = NULL, offpeak_cached_input_per_million = NULL, offpeak_output_per_million = NULL WHERE model_pattern = ?`)
    .run(1.23, 4.56, 'deepseek-reasoner');
  db.prepare(`DELETE FROM model_pricing WHERE model_pattern IN ('deepseek-flash', 'deepseek-v4-pro')`).run();
  db.prepare("UPDATE settings SET value_json = '1' WHERE key = 'pricing_defaults_version'").run();

  const insertLog = db.prepare(`INSERT INTO usage_logs(id, bot_id, model, input_tokens, output_tokens, cached_input_tokens, cost_usd,
      status, is_playground, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'success', 0, ?)`);
  db.exec('PRAGMA foreign_keys = OFF');
  const oldChatCost = (8633 * oldChat.input + 76 * oldChat.output) / 1_000_000;
  const oldReasonerCost = (2000 * oldReasoner.input + 20 * oldReasoner.output) / 1_000_000;
  insertLog.run('migration-old-chat-log', 'historical-bot', 'deepseek-chat', 8633, 76, 0, oldChatCost, '2026-12-21T12:26:00.000Z');
  insertLog.run('migration-old-reasoner-log', 'historical-bot', 'deepseek-reasoner', 2000, 20, 0, oldReasonerCost, '2026-12-21T12:26:00.000Z');
  db.exec('PRAGMA foreign_keys = ON');

  initializeDatabase({ quiet: true });

  const chatPrice = db.prepare('SELECT * FROM model_pricing WHERE model_pattern = ?').get('deepseek-chat');
  assert.equal(chatPrice.input_per_million, 0.30); assert.equal(chatPrice.output_per_million, 1.20);
  assert.equal(chatPrice.cached_input_per_million, 0.006); assert.equal(chatPrice.offpeak_input_per_million, 0.15);
  assert.equal(chatPrice.offpeak_cached_input_per_million, 0.003); assert.equal(chatPrice.offpeak_output_per_million, 0.60);
  const flash = db.prepare('SELECT * FROM model_pricing WHERE model_pattern = ?').get('deepseek-flash');
  assert.equal(flash.input_per_million, 0.30); assert.equal(flash.cached_input_per_million, 0.006);
  const pro = db.prepare('SELECT * FROM model_pricing WHERE model_pattern = ?').get('deepseek-v4-pro');
  assert.equal(pro.input_per_million, 1.32); assert.equal(pro.offpeak_cached_input_per_million, 0.022);
  const reasoner = db.prepare('SELECT * FROM model_pricing WHERE model_pattern = ?').get('deepseek-reasoner');
  assert.equal(reasoner.input_per_million, 1.23); assert.equal(reasoner.output_per_million, 4.56, 'custom row must stay untouched');
  assert.equal(Number(JSON.parse(db.prepare("SELECT value_json FROM settings WHERE key = 'pricing_defaults_version'").get().value_json)), 2);

  const repairedChat = db.prepare('SELECT cost_usd FROM usage_logs WHERE id = ?').get('migration-old-chat-log').cost_usd;
  assert.ok(Math.abs(repairedChat - 0.00134055) < 1e-12, `screenshot scenario should be off-peak V4.1 Flash cache-miss, got ${repairedChat}`);
  assert.equal(db.prepare('SELECT cost_usd FROM usage_logs WHERE id = ?').get('migration-old-reasoner-log').cost_usd, oldReasonerCost, 'custom-priced model log is not rewritten');

  // Calling initialization again (every server start) must be idempotent: no second discount/backfill.
  initializeDatabase({ quiet: true });
  assert.ok(Math.abs(db.prepare('SELECT cost_usd FROM usage_logs WHERE id = ?').get('migration-old-chat-log').cost_usd - repairedChat) < 1e-15);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM model_pricing WHERE model_pattern = ?').get('deepseek-flash').n, 1);
});
