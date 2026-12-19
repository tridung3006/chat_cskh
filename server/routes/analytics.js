import express from 'express';
import { db, parseJson } from '../db.js';
import { ApiError, parseDateRange } from '../security.js';
import { requireAuth, accessibleBots, authorizeBot } from '../auth.js';

const router = express.Router();
router.use(requireAuth);

function emptyMetrics() {
  return {
    totalConversations: 0, totalMessages: 0, uniqueVisitors: 0, avgResponseTimeMs: null,
    positiveFeedback: 0, negativeFeedback: 0, positiveRate: null,
    unanswered: 0, contactClicks: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0,
    apiErrors: 0, providerCalls: 0, unpricedCalls: 0, needsSupport: 0
  };
}

function num(value) { return Number(value || 0); }
function roundCost(value) { return Math.round(num(value) * 1_000_000) / 1_000_000; }

function periodMetrics(ids, from, to) {
  const metrics = emptyMetrics();
  if (!ids.length) return metrics;
  const ph = ids.map(() => '?').join(',');
  const conv = db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(status = 'needs_support'), 0) AS needsSupport, COUNT(DISTINCT visitor_id) AS visitors
    FROM conversations WHERE is_playground = 0 AND bot_id IN (${ph}) AND last_message_at >= ? AND last_message_at <= ?`).get(...ids, from, to);
  metrics.totalConversations = num(conv.total);
  metrics.uniqueVisitors = num(conv.visitors);
  metrics.needsSupport = num(conv.needsSupport);
  const messages = db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.is_playground = 0 AND c.bot_id IN (${ph}) AND m.created_at >= ? AND m.created_at <= ?`).get(...ids, from, to);
  metrics.totalMessages = num(messages.n);
  const unanswered = db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.is_playground = 0 AND c.bot_id IN (${ph}) AND m.created_at >= ? AND m.created_at <= ? AND m.role = 'assistant' AND m.retrieval_miss = 1`).get(...ids, from, to);
  metrics.unanswered = num(unanswered.n);
  const feedback = db.prepare(`SELECT COALESCE(SUM(f.rating = 1), 0) AS positive, COALESCE(SUM(f.rating = -1), 0) AS negative
    FROM feedback f JOIN conversations c ON c.id = f.conversation_id
    WHERE c.is_playground = 0 AND f.bot_id IN (${ph}) AND f.created_at >= ? AND f.created_at <= ?`).get(...ids, from, to);
  metrics.positiveFeedback = num(feedback.positive);
  metrics.negativeFeedback = num(feedback.negative);
  metrics.positiveRate = metrics.positiveFeedback + metrics.negativeFeedback > 0
    ? Math.round(metrics.positiveFeedback / (metrics.positiveFeedback + metrics.negativeFeedback) * 1000) / 10 : null;
  const usage = db.prepare(`SELECT COUNT(*) AS calls, COALESCE(SUM(input_tokens), 0) AS inputTokens, COALESCE(SUM(output_tokens), 0) AS outputTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd, AVG(CASE WHEN status = 'success' THEN latency_ms END) AS avgLatency,
      COALESCE(SUM(status = 'error'), 0) AS errors,
      COALESCE(SUM(status = 'success' AND cost_usd IS NULL), 0) AS unpriced
    FROM usage_logs WHERE is_playground = 0 AND bot_id IN (${ph}) AND created_at >= ? AND created_at <= ?`).get(...ids, from, to);
  metrics.providerCalls = num(usage.calls);
  metrics.inputTokens = num(usage.inputTokens);
  metrics.outputTokens = num(usage.outputTokens);
  metrics.estimatedCostUsd = roundCost(usage.costUsd);
  metrics.avgResponseTimeMs = usage.avgLatency === null ? null : Math.round(num(usage.avgLatency));
  metrics.apiErrors = num(usage.errors);
  metrics.unpricedCalls = num(usage.unpriced);
  const clicks = db.prepare(`SELECT COUNT(*) AS n FROM analytics_events WHERE bot_id IN (${ph}) AND event_type = 'contact_click' AND created_at >= ? AND created_at <= ?`).get(...ids, from, to);
  metrics.contactClicks = num(clicks.n);
  return metrics;
}

function dateSeries(ids, from, to) {
  const days = [];
  const start = new Date(from); const end = new Date(to);
  start.setUTCHours(0, 0, 0, 0);
  const cursor = new Date(start);
  while (cursor <= end && days.length < 370) { days.push(cursor.toISOString().slice(0, 10)); cursor.setUTCDate(cursor.getUTCDate() + 1); }
  const map = new Map(days.map(day => [day, { date: day, conversations: 0, messages: 0, costUsd: 0, errors: 0 }]));
  if (!ids.length) return [...map.values()];
  const ph = ids.map(() => '?').join(',');
  for (const row of db.prepare(`SELECT substr(last_message_at, 1, 10) AS day, COUNT(*) AS n FROM conversations
    WHERE is_playground = 0 AND bot_id IN (${ph}) AND last_message_at >= ? AND last_message_at <= ? GROUP BY day`).all(...ids, from, to)) {
    const item = map.get(row.day); if (item) item.conversations = num(row.n);
  }
  for (const row of db.prepare(`SELECT substr(m.created_at, 1, 10) AS day, COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.is_playground = 0 AND c.bot_id IN (${ph}) AND m.created_at >= ? AND m.created_at <= ? GROUP BY day`).all(...ids, from, to)) {
    const item = map.get(row.day); if (item) item.messages = num(row.n);
  }
  for (const row of db.prepare(`SELECT substr(created_at, 1, 10) AS day, COALESCE(SUM(cost_usd), 0) AS costUsd, COALESCE(SUM(status = 'error'), 0) AS errors
    FROM usage_logs WHERE is_playground = 0 AND bot_id IN (${ph}) AND created_at >= ? AND created_at <= ? GROUP BY day`).all(...ids, from, to)) {
    const item = map.get(row.day); if (item) { item.costUsd = roundCost(row.costUsd); item.errors = num(row.errors); }
  }
  return [...map.values()];
}

function topQuestions(ids, from, to) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  return db.prepare(`SELECT TRIM(m.content) AS question, COUNT(*) AS count, MAX(m.created_at) AS lastAskedAt
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.is_playground = 0 AND m.role = 'user' AND c.bot_id IN (${ph}) AND m.created_at >= ? AND m.created_at <= ?
    GROUP BY TRIM(m.content) ORDER BY count DESC, lastAskedAt DESC LIMIT 8`).all(...ids, from, to)
    .map(row => ({ question: row.question, count: num(row.count), lastAskedAt: row.lastAskedAt }));
}

function unansweredQuestions(ids, from, to) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  return db.prepare(`SELECT u.id AS userMessageId, u.conversation_id AS conversationId, TRIM(u.content) AS question,
      COUNT(*) AS count, MAX(a.created_at) AS latestAt
    FROM messages a JOIN messages u ON u.id = a.parent_message_id JOIN conversations c ON c.id = a.conversation_id
    WHERE c.is_playground = 0 AND a.role = 'assistant' AND a.retrieval_miss = 1 AND c.bot_id IN (${ph}) AND a.created_at >= ? AND a.created_at <= ?
    GROUP BY TRIM(u.content) ORDER BY latestAt DESC LIMIT 10`).all(...ids, from, to)
    .map(row => ({ question: row.question, count: num(row.count), latestAt: row.latestAt, userMessageId: row.userMessageId, conversationId: row.conversationId }));
}

function recentErrors(ids, from, to) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  return db.prepare(`SELECT l.id, l.bot_id AS botId, b.name AS botName, l.conversation_id AS conversationId,
      l.provider, l.model, l.error_code AS code, l.error_message AS message, l.created_at AS createdAt
    FROM usage_logs l LEFT JOIN bots b ON b.id = l.bot_id
    WHERE l.is_playground = 0 AND l.status = 'error' AND l.bot_id IN (${ph}) AND l.created_at >= ? AND l.created_at <= ?
    ORDER BY l.created_at DESC LIMIT 12`).all(...ids, from, to);
}

function contactChannels(ids, from, to) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT metadata_json FROM analytics_events WHERE event_type = 'contact_click' AND bot_id IN (${ph}) AND created_at >= ? AND created_at <= ?`).all(...ids, from, to);
  const map = new Map();
  for (const row of rows) {
    const meta = parseJson(row.metadata_json, {});
    const label = String(meta.label || meta.channel || 'Liên hệ');
    map.set(label, (map.get(label) || 0) + 1);
  }
  return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

router.get('/', (req, res) => {
  const { from, to } = parseDateRange(req.query, 30);
  const bots = accessibleBots(req.user);
  let selected = bots;
  if (req.query.botId) {
    const { bot } = authorizeBot(req, String(req.query.botId));
    selected = [bot];
  }
  const ids = selected.map(bot => bot.id);
  const overall = periodMetrics(ids, from, to);
  const perBot = selected.map(bot => ({
    botId: bot.id, botName: bot.name, status: bot.status,
    ...periodMetrics([bot.id], from, to)
  }));
  res.json({
    range: { from, to }, scope: req.query.botId ? 'bot' : 'workspace',
    metrics: overall, perBot, timeseries: dateSeries(ids, from, to),
    topQuestions: topQuestions(ids, from, to),
    unansweredQuestions: unansweredQuestions(ids, from, to),
    recentErrors: recentErrors(ids, from, to),
    contactChannels: contactChannels(ids, from, to),
    definitions: {
      positiveRate: 'Số lượt đánh giá thích chia cho tổng lượt thích và không thích trong kỳ. Không phải tỷ lệ giải quyết thành công.',
      averageResponseTime: 'Thời gian trung bình của các lần gọi nhà cung cấp AI thành công; không gồm phản hồi dự phòng không gọi AI.',
      estimatedCost: 'Số token nhà cung cung cấp trả về nhân đơn giá ước tính trong Settings → Bảng giá AI.',
      unanswered: 'Câu trả lời dự phòng do không tìm thấy nguồn kiến thức phù hợp hoặc do model xác nhận không đủ thông tin.'
    }
  });
});

export default router;
