import express from 'express';
import { providerDefaults } from '../config.js';
import { db, nowIso, audit, parseJson } from '../db.js';
import { encryptSecret, decryptSecret, newId } from '../crypto.js';
import { ApiError, sanitizeErrorMessage } from '../security.js';
import { requireAuth, requireRole } from '../auth.js';
import { validateProviderBaseUrl, listModels, ProviderError } from '../providers.js';
import { ah } from '../http.js';

const router = express.Router();
const TYPES = new Set(Object.keys(providerDefaults));

router.use(requireAuth);

function publicProvider(row) {
  return {
    id: row.id, name: row.name, type: row.type, baseUrl: row.base_url,
    defaultModel: row.default_model || '', hasKey: Boolean(row.api_key_enc), keyLast4: row.key_last4 || null,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

router.get('/', (_req, res) => {
  res.json({ providers: db.prepare('SELECT * FROM ai_providers ORDER BY created_at').all().map(publicProvider), defaults: providerDefaults });
});

router.post('/', requireRole('owner', 'admin'), ah(async (req, res) => {
  const type = String(req.body?.type || '');
  if (!TYPES.has(type)) throw new ApiError(400, 'INVALID_PROVIDER', 'Loại nhà cung cấp AI không hợp lệ.');
  const name = String(req.body?.name || providerDefaults[type].label).trim().slice(0, 80);
  if (name.length < 2) throw new ApiError(400, 'INVALID_PROVIDER', 'Tên nhà cung cấp phải có ít nhất 2 ký tự.');
  const rawBase = String(req.body?.baseUrl || providerDefaults[type].baseUrl || '').trim();
  if (!rawBase) throw new ApiError(400, 'INVALID_PROVIDER_URL', 'Cần nhập Base URL cho endpoint tùy chỉnh.');
  const baseUrl = await validateProviderBaseUrl(rawBase, type);
  const apiKey = String(req.body?.apiKey || '').trim();
  if (type !== 'custom' && !apiKey) throw new ApiError(400, 'INVALID_API_KEY', 'Cần nhập API key cho nhà cung cấp này.');
  if (apiKey.length > 500) throw new ApiError(400, 'INVALID_API_KEY', 'API key quá dài.');
  const defaultModel = String(req.body?.defaultModel || providerDefaults[type].model || '').trim().slice(0, 120);
  const id = newId();
  const t = nowIso();
  db.prepare(`INSERT INTO ai_providers(id, name, type, base_url, api_key_enc, key_last4, default_model, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, type, baseUrl, apiKey ? encryptSecret(apiKey) : null, apiKey ? apiKey.slice(-4) : null, defaultModel, req.user.id, t, t);
  audit({ userId: req.user.id, action: 'provider.create', entityType: 'ai_provider', entityId: id, details: { name, type, baseUrl } });
  res.status(201).json({ provider: publicProvider(db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id)) });
}));

router.patch('/:id', requireRole('owner', 'admin'), ah(async (req, res) => {
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROVIDER_NOT_FOUND', 'Không tìm thấy nhà cung cấp AI.');
  const type = Object.hasOwn(req.body || {}, 'type') ? String(req.body.type) : row.type;
  if (!TYPES.has(type)) throw new ApiError(400, 'INVALID_PROVIDER', 'Loại nhà cung cấp AI không hợp lệ.');
  const name = Object.hasOwn(req.body || {}, 'name') ? String(req.body.name || '').trim().slice(0, 80) : row.name;
  if (name.length < 2) throw new ApiError(400, 'INVALID_PROVIDER', 'Tên nhà cung cấp phải có ít nhất 2 ký tự.');
  const rawBase = Object.hasOwn(req.body || {}, 'baseUrl') ? String(req.body.baseUrl || '') : row.base_url;
  if (!rawBase.trim()) throw new ApiError(400, 'INVALID_PROVIDER_URL', 'Base URL không được để trống.');
  const baseUrl = await validateProviderBaseUrl(rawBase, type);
  const apiKey = req.body?.apiKey ? String(req.body.apiKey).trim() : '';
  if (apiKey.length > 500) throw new ApiError(400, 'INVALID_API_KEY', 'API key quá dài.');
  const defaultModel = Object.hasOwn(req.body || {}, 'defaultModel') ? String(req.body.defaultModel || '').trim().slice(0, 120) : row.default_model;
  const nextEnc = apiKey ? encryptSecret(apiKey) : row.api_key_enc;
  if (type !== 'custom' && !nextEnc) throw new ApiError(400, 'INVALID_API_KEY', 'Cần nhập API key cho nhà cung cấp này.');
  db.prepare('UPDATE ai_providers SET name = ?, type = ?, base_url = ?, api_key_enc = ?, key_last4 = ?, default_model = ?, updated_at = ? WHERE id = ?')
    .run(name, type, baseUrl, nextEnc, apiKey ? apiKey.slice(-4) : row.key_last4, defaultModel, nowIso(), row.id);
  audit({ userId: req.user.id, action: 'provider.update', entityType: 'ai_provider', entityId: row.id, details: { name, type, baseUrl, keyChanged: Boolean(apiKey) } });
  res.json({ provider: publicProvider(db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(row.id)) });
}));

router.delete('/:id', requireRole('owner', 'admin'), (req, res) => {
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROVIDER_NOT_FOUND', 'Không tìm thấy nhà cung cấp AI.');
  const usedBots = [];
  for (const bot of db.prepare('SELECT id, name FROM bots').all()) {
    const draft = db.prepare('SELECT draft_json FROM bot_configs WHERE bot_id = ?').get(bot.id);
    if (draft && parseJson(draft.draft_json, {})?.ai?.providerId === row.id) usedBots.push({ id: bot.id, name: bot.name });
  }
  for (const version of db.prepare('SELECT bot_id, config_json FROM bot_config_versions WHERE config_json LIKE ?').all(`%${row.id}%`)) {
    if (parseJson(version.config_json, {})?.ai?.providerId === row.id) {
      const bot = db.prepare('SELECT id, name FROM bots WHERE id = ?').get(version.bot_id);
      if (bot && !usedBots.some(item => item.id === bot.id)) usedBots.push({ id: bot.id, name: bot.name });
    }
  }
  if (usedBots.length) throw new ApiError(409, 'PROVIDER_IN_USE', `Không thể xóa: nhà cung cấp đang được dùng bởi ${usedBots.map(b => b.name).join(', ')}.`);
  db.prepare('DELETE FROM ai_providers WHERE id = ?').run(row.id);
  audit({ userId: req.user.id, action: 'provider.delete', entityType: 'ai_provider', entityId: row.id, details: { name: row.name, type: row.type } });
  res.json({ ok: true });
});

router.post('/:id/test', requireRole('owner', 'admin'), ah(async (req, res) => {
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROVIDER_NOT_FOUND', 'Không tìm thấy nhà cung cấp AI.');
  const apiKey = row.api_key_enc ? decryptSecret(row.api_key_enc) : '';
  const started = Date.now();
  try {
    const models = await listModels({ type: row.type, baseUrl: row.base_url, apiKey, defaultModel: row.default_model });
    res.json({ ok: true, latencyMs: Date.now() - started, models: models.slice(0, 40), modelCount: models.length, message: 'Kết nối thành công.' });
  } catch (error) {
    const message = sanitizeErrorMessage(error instanceof ProviderError ? error.message : error.message, 400);
    res.json({ ok: false, latencyMs: Date.now() - started, error: { code: error.code || 'TEST_FAILED', message: message || 'Không kết nối được nhà cung cấp AI.' }, models: [] });
  }
}));

export default router;
