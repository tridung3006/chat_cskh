import express from 'express';
import { db, nowIso, parseJson, audit } from '../db.js';
import { ApiError, parsePagination, clientIp } from '../security.js';
import { requireAuth, accessibleBotIds, botAccess, authorizeBot } from '../auth.js';
import { ah } from '../http.js';
import { sanitizeErrorMessage } from '../security.js';

const router = express.Router();
router.use(requireAuth);

function parseOptionalDate(value, name) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, 'INVALID_DATE', `Ngày ${name} không hợp lệ.`);
  return date.toISOString();
}

function buildFilter(req, { ignorePagination = true } = {}) {
  const where = ['c.is_playground = 0'];
  const params = [];
  const allowed = accessibleBotIds(req.user);
  if (allowed !== null) {
    if (!allowed.length) return { where: '1 = 0', params: [], countWhere: '1 = 0', countParams: [] };
    where.push(`c.bot_id IN (${allowed.map(() => '?').join(',')})`);
    params.push(...allowed);
  }
  if (req.query.botId) {
    const botId = String(req.query.botId);
    if (allowed !== null && !allowed.includes(botId)) return { where: '1 = 0', params: [], countWhere: '1 = 0', countParams: [] };
    where.push('c.bot_id = ?'); params.push(botId);
  }
  if (req.query.status && ['open', 'needs_support', 'closed'].includes(String(req.query.status))) {
    where.push('c.status = ?'); params.push(String(req.query.status));
  }
  if (req.query.rating === 'positive') where.push('c.rating = 1');
  else if (req.query.rating === 'negative') where.push('c.rating = -1');
  else if (req.query.rating === 'none') where.push('c.rating IS NULL');
  if (req.query.unanswered === 'true' || req.query.unanswered === '1') {
    where.push("EXISTS (SELECT 1 FROM messages um WHERE um.conversation_id = c.id AND um.role = 'assistant' AND um.retrieval_miss = 1)");
  }
  const from = parseOptionalDate(req.query.from, 'bắt đầu');
  const to = parseOptionalDate(req.query.to, 'kết thúc');
  if (from) { where.push('c.last_message_at >= ?'); params.push(from); }
  if (to) { where.push('c.last_message_at <= ?'); params.push(to); }
  const search = String(req.query.search || '').trim().slice(0, 200);
  if (search) {
    const like = `%${search}%`;
    where.push('(c.id LIKE ? OR c.page_url LIKE ? OR EXISTS (SELECT 1 FROM messages sm WHERE sm.conversation_id = c.id AND sm.content LIKE ?))');
    params.push(like, like, like);
  }
  return { where: where.join(' AND '), params };
}

function conversationPreview(row) {
  const last = db.prepare("SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY rowid DESC LIMIT 1").get(row.id);
  const unanswered = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND retrieval_miss = 1").get(row.id).n;
  return {
    id: row.id, botId: row.bot_id, botName: row.bot_name || '', status: row.status,
    startedAt: row.started_at, lastMessageAt: row.last_message_at, messageCount: row.message_count,
    rating: row.rating, pageUrl: row.page_url || '', websiteUrl: row.website_url || '',
    preview: String(last?.content || '').replace(/\s+/g, ' ').slice(0, 160), unansweredCount: unanswered
  };
}

function getConversationOrThrow(req) {
  const row = db.prepare(`SELECT c.*, b.name AS bot_name, b.website_url FROM conversations c JOIN bots b ON b.id = c.bot_id
    WHERE c.id = ? AND c.is_playground = 0`).get(req.params.id);
  if (!row) throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy cuộc hội thoại.');
  const access = botAccess(req.user, row.bot_id);
  if (!access) throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy cuộc hội thoại.');
  return { row, access };
}

function mapMessage(row, feedbackMap) {
  return {
    id: row.id, role: row.role, content: row.content, createdAt: row.created_at, parentMessageId: row.parent_message_id,
    sources: parseJson(row.sources_json, []), inputTokens: row.input_tokens, outputTokens: row.output_tokens,
    latencyMs: row.latency_ms, provider: row.provider, model: row.model, reportedModel: row.reported_model || null, costUsd: row.cost_usd,
    unanswered: Boolean(row.retrieval_miss), errorCode: row.error_code || null, errorMessage: row.error_message || '',
    cacheHit: Boolean(row.cache_hit), cachedInputTokens: Number(row.cached_input_tokens || 0),
    feedback: feedbackMap.get(row.id) || null
  };
}

function conversationDetail(row) {
  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND bot_id = ? ORDER BY rowid').all(row.id, row.bot_id);
  const feedbackRows = db.prepare('SELECT * FROM feedback WHERE conversation_id = ? AND bot_id = ?').all(row.id, row.bot_id);
  const feedbackMap = new Map(feedbackRows.map(f => [f.message_id, { rating: f.rating, createdAt: f.created_at }]));
  const usage = db.prepare(`SELECT COALESCE(SUM(input_tokens), 0) AS inputTokens, COALESCE(SUM(output_tokens), 0) AS outputTokens,
      COALESCE(SUM(cached_input_tokens), 0) AS cachedInputTokens, COALESCE(SUM(cache_creation_input_tokens), 0) AS cacheCreationInputTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd, SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors
    FROM usage_logs WHERE conversation_id = ? AND bot_id = ?`).get(row.id, row.bot_id);
  const answerCacheHits = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND bot_id = ? AND cache_hit = 1').get(row.id, row.bot_id).n;
  const events = db.prepare('SELECT event_type, metadata_json, created_at FROM analytics_events WHERE conversation_id = ? AND bot_id = ? ORDER BY id DESC LIMIT 30').all(row.id, row.bot_id)
    .map(e => ({ type: e.event_type, metadata: parseJson(e.metadata_json, {}), createdAt: e.created_at }));
  return {
    id: row.id, botId: row.bot_id, botName: row.bot_name || '', status: row.status, rating: row.rating,
    startedAt: row.started_at, lastMessageAt: row.last_message_at, messageCount: row.message_count,
    pageUrl: row.page_url || '', websiteUrl: row.website_url || row.website_url || '', visitorId: row.visitor_id || '',
    messages: messages.map(m => mapMessage(m, feedbackMap)),
    usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cachedInputTokens: usage.cachedInputTokens || 0,
      cacheCreationInputTokens: usage.cacheCreationInputTokens || 0, costUsd: usage.costUsd, errors: usage.errors || 0,
      answerCacheHits: answerCacheHits || 0 },
    events
  };
}

router.get('/', (req, res) => {
  const { where, params } = buildFilter(req);
  const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 25, maxSize: 100 });
  const total = db.prepare(`SELECT COUNT(*) AS n FROM conversations c WHERE ${where}`).get(...params).n;
  const rows = db.prepare(`SELECT c.*, b.name AS bot_name, b.website_url FROM conversations c JOIN bots b ON b.id = c.bot_id
    WHERE ${where} ORDER BY c.last_message_at DESC, c.rowid DESC LIMIT ? OFFSET ?`).all(...params, pageSize, offset);
  res.json({ conversations: rows.map(conversationPreview), pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
});

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

router.get('/export.csv', (req, res) => {
  const { where, params } = buildFilter(req);
  const rows = db.prepare(`SELECT c.id AS conversation_id, b.name AS bot_name, c.status, c.started_at, c.page_url, c.visitor_id,
      m.id AS message_id, m.role, m.content, m.created_at, m.input_tokens, m.output_tokens, m.cost_usd, m.sources_json, m.retrieval_miss
    FROM conversations c JOIN bots b ON b.id = c.bot_id LEFT JOIN messages m ON m.conversation_id = c.id
    WHERE ${where} ORDER BY c.last_message_at DESC, m.rowid ASC LIMIT 50000`).all(...params);
  const columns = ['conversation_id', 'bot_name', 'status', 'started_at', 'page_url', 'visitor_id', 'message_id', 'role', 'content', 'created_at', 'input_tokens', 'output_tokens', 'cost_usd', 'sources', 'unanswered'];
  const lines = [columns.join(',')];
  for (const row of rows) {
    let sources = '';
    try { sources = (JSON.parse(row.sources_json || '[]') || []).map(s => s.url || s.title).filter(Boolean).join(' | '); } catch {}
    lines.push([row.conversation_id, row.bot_name, row.status, row.started_at, row.page_url, row.visitor_id, row.message_id, row.role, row.content, row.created_at, row.input_tokens, row.output_tokens, row.cost_usd, sources, row.retrieval_miss ? 'yes' : 'no'].map(csvCell).join(','));
  }
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chat-studio-conversations-${date}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

router.post('/purge', (req, res) => {
  const botId = String(req.body?.botId || '');
  if (!botId) throw new ApiError(400, 'MISSING_BOT', 'Cần chọn chatbot cần xóa lịch sử.');
  const { bot } = authorizeBot(req, botId, { write: true });
  const before = parseOptionalDate(req.body?.before, 'giới hạn');
  let result;
  if (before) result = db.prepare('DELETE FROM conversations WHERE bot_id = ? AND is_playground = 0 AND last_message_at < ?').run(bot.id, before);
  else result = db.prepare('DELETE FROM conversations WHERE bot_id = ? AND is_playground = 0').run(bot.id);
  audit({ userId: req.user.id, botId: bot.id, action: 'conversations.purge', entityType: 'bot', entityId: bot.id, details: { deleted: result.changes, before }, ip: clientIp(req) });
  res.json({ ok: true, deleted: result.changes });
});

router.get('/:id', (req, res) => {
  const { row } = getConversationOrThrow(req);
  res.json({ conversation: conversationDetail(row) });
});

router.patch('/:id', (req, res) => {
  const { row, access } = getConversationOrThrow(req);
  if (access.accessLevel !== 'editor') throw new ApiError(403, 'READ_ONLY', 'Bạn chỉ có quyền xem hội thoại này.');
  const status = String(req.body?.status || '');
  if (!['open', 'needs_support', 'closed'].includes(status)) throw new ApiError(400, 'INVALID_STATUS', 'Trạng thái hội thoại không hợp lệ.');
  db.prepare('UPDATE conversations SET status = ? WHERE id = ? AND bot_id = ?').run(status, row.id, row.bot_id);
  audit({ userId: req.user.id, botId: row.bot_id, action: 'conversation.status', entityType: 'conversation', entityId: row.id, details: { from: row.status, to: status }, ip: clientIp(req) });
  res.json({ conversation: conversationDetail(db.prepare(`SELECT c.*, b.name AS bot_name, b.website_url FROM conversations c JOIN bots b ON b.id = c.bot_id WHERE c.id = ?`).get(row.id)) });
});

router.delete('/:id', (req, res) => {
  const { row, access } = getConversationOrThrow(req);
  if (access.accessLevel !== 'editor') throw new ApiError(403, 'READ_ONLY', 'Bạn chỉ có quyền xem hội thoại này.');
  db.prepare('DELETE FROM conversations WHERE id = ? AND bot_id = ?').run(row.id, row.bot_id);
  audit({ userId: req.user.id, botId: row.bot_id, action: 'conversation.delete', entityType: 'conversation', entityId: row.id, ip: clientIp(req) });
  res.json({ ok: true });
});

export default router;
