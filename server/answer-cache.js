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

export function getCachedAnswer(cacheKey, question = '') {
  if (!answerCacheEnabled() || !cacheKey) return null;
  try {
    const t = nowIso();
    const row = db.prepare('SELECT * FROM ai_answer_cache WHERE cache_key = ? AND expires_at > ?').get(cacheKey, t);
    if (!row) return null;
    if (typeof row.answer !== 'string' || !row.answer.trim()) {
      db.prepare('DELETE FROM ai_answer_cache WHERE cache_key = ?').run(cacheKey);
      return null;
    }
    if (question && !row.question) db.prepare('UPDATE ai_answer_cache SET question = ? WHERE cache_key = ?').run(String(question).slice(0, 1000), cacheKey);
    db.prepare('UPDATE ai_answer_cache SET hit_count = hit_count + 1, last_hit_at = ? WHERE cache_key = ?').run(t, cacheKey);
    return {
      answer: row.answer,
      sources: parseJson(row.sources_json, []),
      provider: row.provider || '',
      model: row.model || '',
      reportedModel: row.reported_model || null,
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

export function storeCachedAnswer({ cacheKey, botId, question = '', answer, sources = [], provider = '', model = '', reportedModel = null, inputTokens = null, outputTokens = null, costUsd = null }) {
  if (!answerCacheEnabled() || !cacheKey || typeof answer !== 'string' || !answer.trim()) return false;
  try {
    const created = nowIso();
    const expires = new Date(Date.now() + config.answerCacheTtlSeconds * 1000).toISOString();
    transaction(() => {
      db.prepare(`INSERT INTO ai_answer_cache(cache_key, bot_id, question, answer, sources_json, provider, model, reported_model, input_tokens, output_tokens, cost_usd, hit_count, created_at, last_hit_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          question = excluded.question,
          answer = excluded.answer, sources_json = excluded.sources_json, provider = excluded.provider,
          model = excluded.model, reported_model = excluded.reported_model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
          cost_usd = excluded.cost_usd, created_at = excluded.created_at, last_hit_at = NULL, hit_count = 0, expires_at = excluded.expires_at`)
        .run(cacheKey, botId, String(question || '').slice(0, 1000), answer, JSON.stringify(Array.isArray(sources) ? sources : []),
          String(provider || ''), String(model || ''), reportedModel || null, inputTokens, outputTokens, costUsd, created, expires);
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

export function getBotAnswerCacheOverview(botId, { limit = 100 } = {}) {
  const t = nowIso();
  const summary = db.prepare(`SELECT COUNT(*) AS activeEntries, COALESCE(SUM(hit_count), 0) AS hits,
      COALESCE(SUM(hit_count * COALESCE(input_tokens, 0)), 0) AS savedInputTokens,
      COALESCE(SUM(hit_count * COALESCE(output_tokens, 0)), 0) AS savedOutputTokens,
      COALESCE(SUM(hit_count * COALESCE(cost_usd, 0)), 0) AS savedCostUsd, MAX(last_hit_at) AS lastHitAt
    FROM ai_answer_cache WHERE bot_id = ? AND expires_at > ?`).get(botId, t);
  const totalEntries = Number(db.prepare('SELECT COUNT(*) AS n FROM ai_answer_cache WHERE bot_id = ?').get(botId).n || 0);
  const promptCache = db.prepare(`SELECT COALESCE(SUM(cached_input_tokens), 0) AS cachedInputTokens,
      COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheCreationInputTokens,
      COALESCE(SUM(CASE WHEN cached_input_tokens > 0 THEN 1 ELSE 0 END), 0) AS callsWithCachedInput
    FROM usage_logs WHERE bot_id = ? AND is_playground = 0`).get(botId);
  const entries = db.prepare(`SELECT cache_key, question, answer, provider, model, reported_model, input_tokens, output_tokens,
      cost_usd, hit_count, created_at, last_hit_at, expires_at
    FROM ai_answer_cache WHERE bot_id = ? AND expires_at > ? ORDER BY COALESCE(last_hit_at, created_at) DESC LIMIT ?`).all(botId, t, limit)
    .map(row => ({
      id: row.cache_key.slice(0, 12), question: row.question || '',
      answerPreview: String(row.answer || '').replace(/\s+/g, ' ').slice(0, 280),
      provider: row.provider || null, model: row.model || null, reportedModel: row.reported_model || null,
      inputTokens: row.input_tokens ?? null, outputTokens: row.output_tokens ?? null, costUsd: row.cost_usd ?? null,
      hitCount: Number(row.hit_count || 0), savedInputTokens: Number(row.hit_count || 0) * Number(row.input_tokens || 0),
      savedOutputTokens: Number(row.hit_count || 0) * Number(row.output_tokens || 0),
      savedCostUsd: Number(row.hit_count || 0) * Number(row.cost_usd || 0),
      createdAt: row.created_at, lastHitAt: row.last_hit_at || null, expiresAt: row.expires_at
    }));
  return {
    answerCacheEnabled: answerCacheEnabled(),
    ttlSeconds: config.answerCacheTtlSeconds,
    maxEntries: config.answerCacheMaxEntries,
    promptCacheEnabled: config.promptCacheEnabled,
    scope: 'first_turn_only',
    summary: {
      activeEntries: Number(summary.activeEntries || 0), totalEntries,
      expiredEntries: Math.max(0, totalEntries - Number(summary.activeEntries || 0)),
      hits: Number(summary.hits || 0), savedInputTokens: Number(summary.savedInputTokens || 0),
      savedOutputTokens: Number(summary.savedOutputTokens || 0), savedCostUsd: Number(summary.savedCostUsd || 0),
      lastHitAt: summary.lastHitAt || null
    },
    promptCache: {
      cachedInputTokens: Number(promptCache.cachedInputTokens || 0),
      cacheCreationInputTokens: Number(promptCache.cacheCreationInputTokens || 0),
      callsWithCachedInput: Number(promptCache.callsWithCachedInput || 0)
    },
    entries
  };
}
