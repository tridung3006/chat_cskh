import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config, defaultPricing } from './config.js';
import { hashPassword, newId } from './crypto.js';
import { costFromPricing } from './pricing.js';

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','agent')) DEFAULT 'agent',
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS ai_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('deepseek','openai','gemini','anthropic','custom')),
  base_url TEXT NOT NULL,
  api_key_enc TEXT,
  key_last4 TEXT,
  default_model TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  widget_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  website_url TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','active','disabled','archived')) DEFAULT 'draft',
  active_kb_generation TEXT,
  published_version INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  monthly_budget_usd REAL NOT NULL DEFAULT 0,
  monthly_request_limit INTEGER NOT NULL DEFAULT 0,
  retention_days INTEGER NOT NULL DEFAULT 90,
  archived_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bots_status ON bots(status);
CREATE TABLE IF NOT EXISTS bot_configs (
  bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
  draft_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_config_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (bot_id, version)
);
CREATE TABLE IF NOT EXISTS bot_ai_keys (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  encrypted_key TEXT NOT NULL,
  last4 TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_domains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  added_by TEXT,
  created_at TEXT NOT NULL,
  last_connected_at TEXT,
  last_checked_at TEXT,
  UNIQUE (bot_id, origin)
);
CREATE TABLE IF NOT EXISTS bot_members (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL CHECK (access_level IN ('editor','viewer')) DEFAULT 'editor',
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, bot_id)
);
CREATE TABLE IF NOT EXISTS bot_assets (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  file_name TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_sources (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('crawl','urls','sitemap','file','text','faq')),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  is_official INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}',
  content_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','processing','ready','failed','disabled')) DEFAULT 'pending',
  last_error TEXT,
  last_warning TEXT,
  last_indexed_at TEXT,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sources_bot ON knowledge_sources(bot_id);

CREATE TABLE IF NOT EXISTS knowledge_generations (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  generation_id TEXT NOT NULL REFERENCES knowledge_generations(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES knowledge_sources(id) ON DELETE SET NULL,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  url TEXT,
  content TEXT NOT NULL,
  official INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_generation ON knowledge_chunks(bot_id, generation_id);
CREATE INDEX IF NOT EXISTS idx_chunks_source ON knowledge_chunks(source_id);

CREATE TABLE IF NOT EXISTS indexing_jobs (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed')) DEFAULT 'queued',
  source_ids_json TEXT NOT NULL DEFAULT '[]',
  progress INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_bot ON indexing_jobs(bot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  visitor_id TEXT,
  visitor_token_hash TEXT,
  website_url TEXT,
  page_url TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','needs_support','closed')) DEFAULT 'open',
  is_playground INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  rating INTEGER,
  metadata_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_conversations_bot_time ON conversations(bot_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_time ON conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL DEFAULT '',
  parent_message_id TEXT,
  sources_json TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  latency_ms INTEGER,
  provider TEXT,
  model TEXT,
  reported_model TEXT,
  cost_usd REAL,
  retrieval_miss INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  cache_hit INTEGER NOT NULL DEFAULT 0,
  cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_bot_time ON messages(bot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (message_id)
);

CREATE TABLE IF NOT EXISTS usage_logs (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  conversation_id TEXT,
  message_id TEXT,
  provider TEXT,
  model TEXT,
  reported_model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  latency_ms INTEGER,
  cost_usd REAL,
  status TEXT NOT NULL CHECK (status IN ('success','error')) DEFAULT 'success',
  error_code TEXT,
  error_message TEXT,
  is_playground INTEGER NOT NULL DEFAULT 0,
  cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  cache_creation_input_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_bot_time ON usage_logs(bot_id, created_at DESC);

-- Cache câu trả lời AI dùng chung cho các khách hỏi giống nhau (chỉ scope an toàn,
-- xem server/answer-cache.js). Không chứa history hay danh tính khách.
CREATE TABLE IF NOT EXISTS ai_answer_cache (
  cache_key TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  question TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL,
  sources_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT,
  model TEXT,
  reported_model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_hit_at TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_answer_cache_bot_expires ON ai_answer_cache(bot_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_answer_cache_expires ON ai_answer_cache(expires_at);

CREATE TABLE IF NOT EXISTS lead_consent_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  checkbox_label TEXT NOT NULL,
  text TEXT NOT NULL,
  controller_name TEXT NOT NULL,
  privacy_policy_url TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  retention_days INTEGER NOT NULL,
  fields_snapshot_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (bot_id, version)
);
CREATE INDEX IF NOT EXISTS idx_lead_consent_bot ON lead_consent_versions(bot_id, version DESC);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  lead_code TEXT NOT NULL UNIQUE,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new','contacted','in_progress','completed')) DEFAULT 'new',
  note TEXT NOT NULL DEFAULT '',
  email_status TEXT NOT NULL CHECK (email_status IN ('pending','sent','failed')) DEFAULT 'pending',
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_last_attempt_at TEXT,
  email_sent_at TEXT,
  email_next_attempt_at TEXT,
  email_last_error TEXT,
  resend_message_id TEXT,
  consent_version_id INTEGER REFERENCES lead_consent_versions(id) ON DELETE SET NULL,
  consent_version INTEGER NOT NULL,
  consent_accepted INTEGER NOT NULL CHECK (consent_accepted = 1),
  consent_accepted_at TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  consent_checkbox_label TEXT NOT NULL,
  consent_title TEXT NOT NULL,
  controller_name TEXT NOT NULL,
  retention_days INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (bot_id, submission_id)
);
CREATE INDEX IF NOT EXISTS idx_leads_bot_time ON leads(bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(bot_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_email_due ON leads(email_status, email_next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_leads_expires ON leads(expires_at);

CREATE TABLE IF NOT EXISTS lead_email_settings (
  bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
  resend_api_key_enc TEXT,
  key_last4 TEXT,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL DEFAULT '',
  recipient_emails_json TEXT NOT NULL DEFAULT '[]',
  cc_emails_json TEXT NOT NULL DEFAULT '[]',
  bcc_emails_json TEXT NOT NULL DEFAULT '[]',
  subject_template TEXT NOT NULL,
  template_html TEXT NOT NULL,
  last_test_status TEXT NOT NULL CHECK (last_test_status IN ('never','success','failed')) DEFAULT 'never',
  last_test_at TEXT,
  last_test_message TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  conversation_id TEXT,
  visitor_id TEXT,
  event_type TEXT NOT NULL,
  metadata_json TEXT,
  page_url TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_bot_time ON analytics_events(bot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  bot_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_bot_time ON audit_logs(bot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS model_pricing (
  model_pattern TEXT PRIMARY KEY,
  input_per_million REAL NOT NULL,
  output_per_million REAL NOT NULL,
  cached_input_per_million REAL,
  offpeak_input_per_million REAL,
  offpeak_cached_input_per_million REAL,
  offpeak_output_per_million REAL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);
`);

// Nâng cấp DB đã tồn tại từ bản trước mà không tạo lại bảng.
if (!db.prepare('PRAGMA table_info(bot_assets)').all().some(column => column.name === 'meta_json')) {
  db.exec("ALTER TABLE bot_assets ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}'");
}
const ensureColumn = (table, column, definition) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(item => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
};
ensureColumn('messages', 'cache_hit', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('messages', 'cached_input_tokens', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('messages', 'reported_model', 'TEXT');
ensureColumn('usage_logs', 'cached_input_tokens', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('usage_logs', 'cache_creation_input_tokens', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('usage_logs', 'reported_model', 'TEXT');
ensureColumn('ai_answer_cache', 'question', "TEXT NOT NULL DEFAULT ''");
ensureColumn('ai_answer_cache', 'reported_model', 'TEXT');
ensureColumn('model_pricing', 'cached_input_per_million', 'REAL');
ensureColumn('model_pricing', 'offpeak_input_per_million', 'REAL');
ensureColumn('model_pricing', 'offpeak_cached_input_per_million', 'REAL');
ensureColumn('model_pricing', 'offpeak_output_per_million', 'REAL');

export const nowIso = () => new Date().toISOString();

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value_json); } catch { return fallback; }
}

export function setSetting(key, value) {
  db.prepare(`INSERT INTO settings(key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .run(key, JSON.stringify(value), nowIso());
}

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

export function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function audit({ userId = null, botId = null, action, entityType = null, entityId = null, details = null, ip = null }) {
  db.prepare(`INSERT INTO audit_logs(user_id, bot_id, action, entity_type, entity_id, details_json, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, botId, action, entityType, entityId, details ? JSON.stringify(details) : null, ip, nowIso());
}

const PRICING_DEFAULTS_VERSION = 2;
const OLD_DEFAULT_DEEPSEEK_PRICING = [
  { modelPattern: 'deepseek-chat', inputPerMillion: 0.27, outputPerMillion: 1.10 },
  { modelPattern: 'deepseek-reasoner', inputPerMillion: 0.55, outputPerMillion: 2.19 }
];

function insertDefaultPricing(row, t) {
  db.prepare(`INSERT INTO model_pricing(model_pattern, input_per_million, output_per_million,
    cached_input_per_million, offpeak_input_per_million, offpeak_cached_input_per_million, offpeak_output_per_million, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.modelPattern, row.inputPerMillion, row.outputPerMillion, row.cachedInputPerMillion ?? null,
      row.offpeakInputPerMillion ?? null, row.offpeakCachedInputPerMillion ?? null, row.offpeakOutputPerMillion ?? null, t);
}

function repairLegacyDeepSeekCosts(migratedPatterns) {
  if (!migratedPatterns.length) return;
  const updateLog = db.prepare('UPDATE usage_logs SET cost_usd = ? WHERE id = ?');
  const updateMessage = db.prepare('UPDATE messages SET cost_usd = ? WHERE id = ? AND bot_id = ?');
  const updateCache = db.prepare('UPDATE ai_answer_cache SET cost_usd = ? WHERE cache_key = ?');
  for (const pattern of migratedPatterns) {
      const legacyPrice = OLD_DEFAULT_DEEPSEEK_PRICING.find(row => row.modelPattern === pattern);
      const newPrice = defaultPricing.find(row => row.modelPattern === pattern);
      if (!legacyPrice || !newPrice) continue;
      const oldCost = (inputTokens, outputTokens) => ((Number(inputTokens) || 0) * legacyPrice.inputPerMillion + (Number(outputTokens) || 0) * legacyPrice.outputPerMillion) / 1_000_000;
      const logs = db.prepare(`SELECT id, message_id, bot_id, input_tokens, output_tokens, cached_input_tokens, cost_usd, model, created_at
        FROM usage_logs WHERE lower(model) = ? AND status = 'success' AND cost_usd IS NOT NULL`).all(pattern);
      for (const log of logs) {
        if (!Number.isFinite(log.cost_usd) || Math.abs(log.cost_usd - oldCost(log.input_tokens, log.output_tokens)) > 1e-9) continue;
        const next = costFromPricing(newPrice, {
          model: log.model, inputTokens: log.input_tokens, outputTokens: log.output_tokens,
          cachedInputTokens: log.cached_input_tokens || 0, at: log.created_at
        });
        if (next === null) continue;
        updateLog.run(next, log.id);
        if (log.message_id) updateMessage.run(next, log.message_id, log.bot_id);
      }
      const cachedRows = db.prepare('SELECT cache_key, input_tokens, output_tokens, cost_usd, created_at FROM ai_answer_cache WHERE lower(model) = ? AND cost_usd IS NOT NULL').all(pattern);
      for (const row of cachedRows) {
        if (!Number.isFinite(row.cost_usd) || Math.abs(row.cost_usd - oldCost(row.input_tokens, row.output_tokens)) > 1e-9) continue;
        const next = costFromPricing(newPrice, {
          model: pattern, inputTokens: row.input_tokens, outputTokens: row.output_tokens,
          cachedInputTokens: 0, at: row.created_at
        });
        if (next !== null) updateCache.run(next, row.cache_key);
      }
  }
  audit({ action: 'pricing.defaults_recalculated', entityType: 'settings', entityId: 'model_pricing', details: { patterns: migratedPatterns } });
}

function migrateDefaultPricing() {
  const pricingCount = db.prepare('SELECT COUNT(*) AS n FROM model_pricing').get().n;
  if (!pricingCount) {
    const t = nowIso();
    transaction(() => {
      for (const row of defaultPricing) insertDefaultPricing(row, t);
      setSetting('pricing_defaults_version', PRICING_DEFAULTS_VERSION);
    });
    return;
  }
  if (Number(getSetting('pricing_defaults_version', 0) || 0) >= PRICING_DEFAULTS_VERSION) return;
  const t = nowIso();
  const migratedPatterns = [];
  transaction(() => {
    // Add only newly introduced current DeepSeek models; never re-add a row an admin removed.
    for (const row of defaultPricing.filter(item => ['deepseek-flash', 'deepseek-v4-pro'].includes(item.modelPattern))) {
      if (!db.prepare('SELECT 1 FROM model_pricing WHERE model_pattern = ?').get(row.modelPattern)) insertDefaultPricing(row, t);
    }
    for (const legacy of OLD_DEFAULT_DEEPSEEK_PRICING) {
      const existing = db.prepare('SELECT * FROM model_pricing WHERE model_pattern = ?').get(legacy.modelPattern);
      if (existing && existing.input_per_million === legacy.inputPerMillion && existing.output_per_million === legacy.outputPerMillion
        && existing.cached_input_per_million == null && existing.offpeak_input_per_million == null
        && existing.offpeak_cached_input_per_million == null && existing.offpeak_output_per_million == null) {
        const next = defaultPricing.find(row => row.modelPattern === legacy.modelPattern);
        db.prepare(`UPDATE model_pricing SET input_per_million = ?, output_per_million = ?, cached_input_per_million = ?,
          offpeak_input_per_million = ?, offpeak_cached_input_per_million = ?, offpeak_output_per_million = ?, updated_at = ? WHERE model_pattern = ?`)
          .run(next.inputPerMillion, next.outputPerMillion, next.cachedInputPerMillion ?? null,
            next.offpeakInputPerMillion ?? null, next.offpeakCachedInputPerMillion ?? null, next.offpeakOutputPerMillion ?? null, t, legacy.modelPattern);
        migratedPatterns.push(legacy.modelPattern);
      }
    }
    repairLegacyDeepSeekCosts(migratedPatterns);
    setSetting('pricing_defaults_version', PRICING_DEFAULTS_VERSION);
  });
}

export function initializeDatabase({ quiet = false } = {}) {
  if (!getSetting('workspace')) {
    setSetting('workspace', {
      name: 'Không gian làm việc',
      defaultLocale: 'vi',
      retentionDays: config.defaultRetentionDays
    });
  }
  migrateDefaultPricing();
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (!userCount && config.adminEmail && config.adminPassword) {
    if (config.adminPassword.length < 8) throw new Error('ADMIN_PASSWORD phải dài ít nhất 8 ký tự.');
    const t = nowIso();
    db.prepare(`INSERT INTO users(id, email, name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'owner', ?, ?)`)
      .run(newId(), config.adminEmail, config.adminName, hashPassword(config.adminPassword), t, t);
    if (!quiet) console.info('Đã tạo tài khoản quản trị đầu tiên từ biến môi trường.');
  } else if (!userCount && !quiet) {
    console.warn('Chưa có tài khoản quản trị. Đặt ADMIN_EMAIL và ADMIN_PASSWORD rồi khởi động lại.');
  }
  db.prepare('INSERT INTO schema_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('schema_version', '1');
}

initializeDatabase();
