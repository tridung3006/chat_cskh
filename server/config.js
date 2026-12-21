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
  loginPerIpQuarterHour: int('LOGIN_LIMIT_IP', 20, 1, 200),
  loginPerEmailQuarterHour: int('LOGIN_LIMIT_EMAIL', 8, 1, 50),
  crawlConcurrency: int('CRAWL_CONCURRENCY', 2, 1, 8),
  indexMaxPages: int('INDEX_MAX_PAGES', 80, 1, 500),
  indexMaxCharacters: int('INDEX_MAX_CHARACTERS', 800000, 5000, 3000000),
  uploadMaxBytes: int('UPLOAD_MAX_BYTES', 10 * 1024 * 1024, 1024, 25 * 1024 * 1024),
  autoMigrateLegacy: process.env.AUTO_MIGRATE_LEGACY !== 'false',
  defaultRetentionDays: int('DEFAULT_RETENTION_DAYS', 90, 1, 3650),
  logLevel: process.env.LOG_LEVEL || 'info'
};

export const providerDefaults = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-haiku-latest' },
  custom: { label: 'OpenAI-compatible', baseUrl: '', model: '' }
};

export const defaultPricing = [
  ['deepseek-chat', 0.27, 1.10],
  ['deepseek-reasoner', 0.55, 2.19],
  ['gpt-4o-mini', 0.15, 0.60],
  ['gpt-4o', 2.50, 10.00],
  ['gpt-4.1-mini', 0.40, 1.60],
  ['gemini-2.0-flash', 0.10, 0.40],
  ['gemini-2.5-flash', 0.30, 2.50],
  ['claude-3-5-haiku-latest', 0.80, 4.00],
  ['claude-sonnet-4-0', 3.00, 15.00]
];
