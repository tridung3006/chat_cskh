import { config } from './config.js';
import { db, nowIso, parseJson, transaction } from './db.js';
import { sha256 } from './crypto.js';

// Cache câu trả lời chỉ dùng cho lượt đầu của một hội thoại (không có history) và
// không được dùng cho Playground. Khóa gồm toàn bộ prompt thực tế + cấu hình/model.
// Không lưu câu hỏi gốc hay dữ liệu người dùng trong bảng cache.
const ANSWER_CACHE_VERSION = 1;

export function answerCacheEnabled() {
  return config.answerCacheTtlSeconds > 0;
}

export function normalizeCacheQuestion(value) {
  return String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

export function buildAnswerCacheKey({ bot, configValue, provider, messages }) {
  const canonicalMessages = (Array.isArray(messages) ? messages : []).map(message => ({
    role: String(message.role || ''),
    content: message.role === 'user' ? normalizeCacheQuestion(message.content) : String(message.content || '')
  }));
  return sha256(JSON.stringify({
    version: ANSWER_CACHE_VERSION,
    botId: String(bot?.id || ''),
    configVersion: Number(bot?.published_version) || 0,
    knowledgeGeneration: String(bot?.active_kb_generation || ''),
    providerId: String(provider?.id || ''),
    providerType: String(provider?.type || ''),
    providerBaseUrl: String(provider?.baseUrl || ''),
    model: String(configValue?.ai?.model || ''),
    temperature: Number(configValue?.ai?.temperature),
    maxOutputTokens: Number(configValue?.ai?.maxOutputTokens),
    messages: canonicalMessages
  }));
}

export function getCachedAnswer(cacheKey) {
  if (!answerCacheEnabled() || !cacheKey) return null;
  try {
    const t = nowIso();
    const row = db.prepare('SELECT * FROM ai_answer_cache WHERE cache_key = ? AND expires_at > ?').get(cacheKey, t);
    if (!row) return null;
    if (typeof row.answer !== 'string' || !row.answer.trim()) {
      db.prepare('DELETE FROM ai_answer_cache WHERE cache_key = ?').run(cacheKey);
      return null;
    }
    db.prepare('UPDATE ai_answer_cache SET hit_count = hit_count + 1, last_hit_at = ? WHERE cache_key = ?').run(t, cacheKey);
    return {
      answer: row.answer,
      sources: parseJson(row.sources_json, []),
      provider: row.provider || '',
      model: row.model || '',
      inputTokens: row.input_tokens ?? 0,
      outputTokens: row.output_tokens ?? 0,
      costUsd: row.cost_usd ?? 0,
      hitCount: Number(row.hit_count || 0) + 1,
      createdAt: row.created_at
    };
  } catch (error) {
    // Cache lỗi không được làm hỏng luồng chat; coi như miss.
    console.warn(JSON.stringify({ event: 'answer_cache_read_failed', message: error.message }));
    return null;
  }
}

export function storeCachedAnswer({ cacheKey, botId, answer, sources = [], provider = '', model = '', inputTokens = null, outputTokens = null, costUsd = null }) {
  if (!answerCacheEnabled() || !cacheKey || typeof answer !== 'string' || !answer.trim()) return false;
  try {
    const created = nowIso();
    const expires = new Date(Date.now() + config.answerCacheTtlSeconds * 1000).toISOString();
    transaction(() => {
      db.prepare(`INSERT INTO ai_answer_cache(cache_key, bot_id, answer, sources_json, provider, model, input_tokens, output_tokens, cost_usd, hit_count, created_at, last_hit_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          answer = excluded.answer, sources_json = excluded.sources_json, provider = excluded.provider,
          model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
          cost_usd = excluded.cost_usd, created_at = excluded.created_at, last_hit_at = NULL, hit_count = 0, expires_at = excluded.expires_at`)
        .run(cacheKey, botId, answer, JSON.stringify(Array.isArray(sources) ? sources : []), String(provider || ''), String(model || ''), inputTokens, outputTokens, costUsd, created, expires);
      db.prepare('DELETE FROM ai_answer_cache WHERE bot_id = ? AND expires_at <= ?').run(botId, created);
      const count = db.prepare('SELECT COUNT(*) AS n FROM ai_answer_cache WHERE bot_id = ?').get(botId).n;
      const excess = Number(count) - config.answerCacheMaxEntries;
      if (excess > 0) {
        db.prepare(`DELETE FROM ai_answer_cache WHERE bot_id = ? AND cache_key IN (
          SELECT cache_key FROM ai_answer_cache WHERE bot_id = ?
          ORDER BY COALESCE(last_hit_at, created_at) ASC, created_at ASC LIMIT ?
        )`).run(botId, botId, excess);
      }
    });
    return true;
  } catch (error) {
    // Cache là lớp tối ưu: lỗi ghi không được làm câu trả lời thất bại.
    console.warn(JSON.stringify({ event: 'answer_cache_write_failed', message: error.message }));
    return false;
  }
}

export function purgeExpiredAnswerCache() {
  return Number(db.prepare('DELETE FROM ai_answer_cache WHERE expires_at <= ?').run(nowIso()).changes || 0);
}
