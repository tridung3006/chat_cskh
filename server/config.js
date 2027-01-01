import 'dotenv/config';
import path from 'node:path';

const nodeEnv = process.env.NODE_ENV || 'development';
const encryptionKey = process.env.ENCRYPTION_KEY || process.env.SETTINGS_ENCRYPTION_KEY || '';
if (encryptionKey.length < 32) {
  throw new Error('Thiếu khóa mã hóa: đặt ENCRYPTION_KEY (hoặc SETTINGS_ENCRYPTION_KEY) dài ít nhất 32 ký tự.');
}

const int = (name, fallback, min, max) => {
  const parsed = Number.parseInt(process.env[name] || '', 10);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  return Math.max(min, Math.min(max, value));
};

const publicBaseUrl = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const LEGACY_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const MAX_KNOWLEDGE_UPLOAD_BYTES = 64 * 1024 * 1024;
const legacyUploadMaxBytes = Number.parseInt(process.env.UPLOAD_MAX_BYTES || '', 10);
// .env cũ từng có UPLOAD_MAX_BYTES=10485760 (mặc định cũ). Coi đó là mặc định lịch sử
// và nâng lên 25 MB; giá trị custom khác vẫn được tôn trọng (tối đa 64 MB).
const uploadMaxBytesFallback = Number.isFinite(legacyUploadMaxBytes) && legacyUploadMaxBytes !== LEGACY_UPLOAD_MAX_BYTES
  ? Math.max(1024, Math.min(MAX_KNOWLEDGE_UPLOAD_BYTES, legacyUploadMaxBytes))
  : 25 * 1024 * 1024;

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: int('PORT', 3000, 1, 65535),
  dataDir,
  dbFile: path.join(dataDir, 'chatstudio.sqlite'),
  publicDir: path.resolve('public'),
  publicBaseUrl,
  trustProxy: process.env.TRUST_PROXY === 'true',
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : nodeEnv === 'production',
  encryptionKey,
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: (process.env.ADMIN_NAME || 'Quản trị viên').trim().slice(0, 80),
  legacyAdminToken: process.env.LEGACY_ADMIN_TOKEN || process.env.ADMIN_TOKEN || '',
  adminAllowedIps: (process.env.ADMIN_ALLOWED_IPS || '').split(',').map(v => v.trim()).filter(Boolean),
  allowLocalUrls: process.env.ALLOW_LOCAL_URLS === 'true',
  sessionDays: int('SESSION_DAYS', 7, 1, 30),
  chatPerIpMinute: int('CHAT_LIMIT_IP_PER_MINUTE', 30, 1, 600),
  chatPerSessionMinute: int('CHAT_LIMIT_SESSION_PER_MINUTE', 15, 1, 120),
  chatPerBotMinute: int('CHAT_LIMIT_BOT_PER_MINUTE', 240, 1, 5000),
  answerCacheTtlSeconds: int('AI_ANSWER_CACHE_TTL_SECONDS', 86400, 0, 2592000),
  answerCacheMaxEntries: int('AI_ANSWER_CACHE_MAX_ENTRIES', 500, 1, 5000),
  promptCacheEnabled: process.env.AI_PROMPT_CACHE !== 'false',
  leadPerIpTenMinutes: int('LEAD_LIMIT_IP_10MIN', 5, 1, 1000),
  leadPerVisitorTenMinutes: int('LEAD_LIMIT_VISITOR_10MIN', 3, 1, 500),
  leadPerBotTenMinutes: int('LEAD_LIMIT_BOT_10MIN', 30, 1, 5000),
  leadEmailMaxAttempts: int('LEAD_EMAIL_MAX_ATTEMPTS', 8, 1, 100),
  leadEmailRetryBaseSeconds: int('LEAD_EMAIL_RETRY_BASE_SECONDS', 60, 1, 3600),
  leadEmailRetryMaxSeconds: int('LEAD_EMAIL_RETRY_MAX_SECONDS', 21600, 60, 86400),
  leadEmailRetryIntervalMs: int('LEAD_EMAIL_RETRY_INTERVAL_MS', 30000, 1000, 3600000),
  leadEmailTimeoutMs: int('LEAD_EMAIL_TIMEOUT_MS', 12000, 1000, 60000),
  resendApiBaseUrl: (process.env.RESEND_API_BASE_URL || 'https://api.resend.com').trim().replace(/\/+$/, ''),
  loginPerIpQuarterHour: int('LOGIN_LIMIT_IP', 20, 1, 200),
  loginPerEmailQuarterHour: int('LOGIN_LIMIT_EMAIL', 8, 1, 50),
  crawlConcurrency: int('CRAWL_CONCURRENCY', 2, 1, 8),
  indexMaxPages: int('INDEX_MAX_PAGES', 80, 1, 500),
  indexMaxCharacters: int('INDEX_MAX_CHARACTERS', 800000, 5000, 3000000),
  uploadMaxBytes: int('KNOWLEDGE_UPLOAD_MAX_BYTES', uploadMaxBytesFallback, 1024, MAX_KNOWLEDGE_UPLOAD_BYTES),
  knowledgeUploadMaxFiles: int('KNOWLEDGE_UPLOAD_MAX_FILES', 20, 1, 100),
  autoMigrateLegacy: process.env.AUTO_MIGRATE_LEGACY !== 'false',
  defaultRetentionDays: int('DEFAULT_RETENTION_DAYS', 90, 1, 3650),
  logLevel: process.env.LOG_LEVEL || 'info'
};

export const providerDefaults = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-haiku-latest' },
  custom: { label: 'OpenAI-compatible', baseUrl: '', model: '' }
};

// DeepSeek V4.1 Flash / V4 Pro prices published for 2026-12-21. Input/output are
// peak rates; offpeak columns are the published off-peak rates. The two retired
// aliases below stay priced for users who have not switched their bot yet.
const DEEPSEEK_FLASH_PRICING = {
  inputPerMillion: 0.30, outputPerMillion: 1.20, cachedInputPerMillion: 0.006,
  offpeakInputPerMillion: 0.15, offpeakCachedInputPerMillion: 0.003, offpeakOutputPerMillion: 0.60
};
const DEEPSEEK_V4_PRO_PRICING = {
  inputPerMillion: 1.32, outputPerMillion: 3.96, cachedInputPerMillion: 0.044,
  offpeakInputPerMillion: 0.66, offpeakCachedInputPerMillion: 0.022, offpeakOutputPerMillion: 1.98
};
export const defaultPricing = [
  { modelPattern: 'deepseek-flash', ...DEEPSEEK_FLASH_PRICING },
  { modelPattern: 'deepseek-v4-pro', ...DEEPSEEK_V4_PRO_PRICING },
  { modelPattern: 'deepseek-chat', ...DEEPSEEK_FLASH_PRICING },
  { modelPattern: 'deepseek-reasoner', ...DEEPSEEK_FLASH_PRICING },
  { modelPattern: 'gpt-4o-mini', inputPerMillion: 0.15, outputPerMillion: 0.60 },
  { modelPattern: 'gpt-4o', inputPerMillion: 2.50, outputPerMillion: 10.00 },
  { modelPattern: 'gpt-4.1-mini', inputPerMillion: 0.40, outputPerMillion: 1.60 },
  { modelPattern: 'gemini-2.0-flash', inputPerMillion: 0.10, outputPerMillion: 0.40 },
  { modelPattern: 'gemini-2.5-flash', inputPerMillion: 0.30, outputPerMillion: 2.50 },
  { modelPattern: 'claude-3-5-haiku-latest', inputPerMillion: 0.80, outputPerMillion: 4.00 },
  { modelPattern: 'claude-sonnet-4-0', inputPerMillion: 3.00, outputPerMillion: 15.00 }
];
