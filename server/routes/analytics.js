import express from 'express';
import { db, parseJson } from '../db.js';
import { ApiError, parseDateRange } from '../security.js';
import { requireAuth, accessibleBots, authorizeBot } from '../auth.js';
import { getPublishedConfig, getDraftConfig } from '../bot-service.js';
import { resolvedContactWidgetForConfig } from '../bot-config.js';

const router = express.Router();
router.use(requireAuth);

function emptyMetrics() {
  return {
    totalConversations: 0, totalMessages: 0, uniqueVisitors: 0, avgResponseTimeMs: null,
    positiveFeedback: 0, negativeFeedback: 0, positiveRate: null,
    unanswered: 0, contactClicks: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0,
    apiErrors: 0, providerCalls: 0, unpricedCalls: 0, needsSupport: 0,
    widgetImpressions: 0, menuOpens: 0, aiChatOpens: 0, channelClicks: 0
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
  metrics.channelClicks = metrics.contactClicks;
  const eventCounts = db.prepare(`SELECT event_type, COUNT(*) AS n FROM analytics_events
    WHERE bot_id IN (${ph}) AND created_at >= ? AND created_at <= ? AND event_type IN ('widget_impression','contact_menu_open','ai_chat_open') GROUP BY event_type`).all(...ids, from, to);
  for (const row of eventCounts) {
    if (row.event_type === 'widget_impression') metrics.widgetImpressions = num(row.n);
    else if (row.event_type === 'contact_menu_open') metrics.menuOpens = num(row.n);
    else if (row.event_type === 'ai_chat_open') metrics.aiChatOpens = num(row.n);
  }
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

function contactWidgetAnalytics(ids, from, to, selectedBots) {
  const empty = {
    impressions: 0, menuOpens: 0, channelClicks: 0, aiChatOpens: 0, aiConversations: 0,
    channelClickRate: null, aiOpenRate: null, channels: [], daily: [], hourly: [], pages: [], devices: []
  };
  if (!ids.length) return empty;
  const ph = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT bot_id, event_type, metadata_json, page_url, created_at FROM analytics_events
    WHERE bot_id IN (${ph}) AND created_at >= ? AND created_at <= ?
      AND event_type IN ('contact_click','widget_impression','contact_menu_open','ai_chat_open') ORDER BY created_at ASC`).all(...ids, from, to);
  const botsById = new Map(selectedBots.map(bot => [bot.id, bot]));
  const configured = new Map();
  for (const bot of selectedBots) {
    const cfg = getPublishedConfig(bot) || getDraftConfig(bot.id);
    if (!cfg) continue;
    const widget = resolvedContactWidgetForConfig(cfg, bot.widget_id);
    for (const channel of widget.channels) {
      if (!channel.enabled || channel.visibility?.desktop === false && channel.visibility?.mobile === false) continue;
      if (widget.mode === 'contact_only' && channel.action?.type === 'ai_chat') continue;
      configured.set(`${bot.id}:${channel.id}`, {
        channelId: channel.id, channelName: channel.name || channel.label, label: channel.label || channel.name,
        botId: bot.id, botName: bot.name, actionType: channel.action?.type || '', icon: channel.icon?.icon || 'link',
        clicks: 0, desktopClicks: 0, mobileClicks: 0, unknownClicks: 0
      });
    }
  }
  const channelMap = new Map(configured);
  const days = new Map(); const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, clicks: 0 }));
  const pages = new Map(); const devices = new Map(['desktop', 'mobile', 'unknown'].map(device => [device, { device, clicks: 0 }]));
  for (const row of rows) {
    const meta = parseJson(row.metadata_json, {});
    const device = ['desktop', 'mobile'].includes(meta.device) ? meta.device : 'unknown';
    if (row.event_type === 'widget_impression') empty.impressions++;
    else if (row.event_type === 'contact_menu_open') empty.menuOpens++;
    else if (row.event_type === 'ai_chat_open') empty.aiChatOpens++;
    if (row.event_type === 'contact_click') {
      empty.channelClicks++;
      const channelId = String(meta.channelId || meta.channel || 'unknown');
      const key = `${row.bot_id}:${channelId}`;
      const bot = botsById.get(row.bot_id);
      const item = channelMap.get(key) || {
        channelId, channelName: String(meta.channelName || meta.label || 'Liên hệ'), label: String(meta.label || meta.channelName || 'Liên hệ'),
        botId: row.bot_id, botName: bot?.name || '', actionType: String(meta.actionType || meta.type || ''), icon: 'link',
        clicks: 0, desktopClicks: 0, mobileClicks: 0, unknownClicks: 0
      };
      item.clicks++;
      if (device === 'desktop') item.desktopClicks++; else if (device === 'mobile') item.mobileClicks++; else item.unknownClicks++;
      channelMap.set(key, item);
      const day = String(row.created_at || '').slice(0, 10);
      if (day) { const d = days.get(day) || { date: day, clicks: 0 }; d.clicks++; days.set(day, d); }
      const hour = new Date(row.created_at).getUTCHours(); if (Number.isFinite(hour) && hours[hour]) hours[hour].clicks++;
      const page = String(row.page_url || '').slice(0, 1000) || '(không xác định)';
      pages.set(page, (pages.get(page) || 0) + 1);
      devices.get(device).clicks++;
    }
  }
  const channelList = [...channelMap.values()].map(item => ({
    ...item,
    clickRate: empty.menuOpens > 0 ? Math.round(item.clicks / empty.menuOpens * 1000) / 10 : null,
    sharePercent: empty.channelClicks > 0 ? Math.round(item.clicks / empty.channelClicks * 1000) / 10 : 0
  })).sort((a, b) => b.clicks - a.clicks || a.label.localeCompare(b.label, 'vi'));
  const start = new Date(from); start.setUTCHours(0, 0, 0, 0); const end = new Date(to);
  const daily = []; const cursor = new Date(start);
  while (cursor <= end && daily.length < 370) {
    const day = cursor.toISOString().slice(0, 10);
    daily.push({ date: day, impressions: 0, menuOpens: 0, clicks: days.get(day)?.clicks || 0, aiChatOpens: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  // Bổ sung impression/menu/ai-open theo ngày từ bảng events (truy vấn gọn theo substr).
  for (const row of db.prepare(`SELECT substr(created_at,1,10) AS day, event_type, COUNT(*) AS n FROM analytics_events
    WHERE bot_id IN (${ph}) AND created_at >= ? AND created_at <= ? AND event_type IN ('widget_impression','contact_menu_open','ai_chat_open') GROUP BY day, event_type`).all(...ids, from, to)) {
    const item = daily.find(day => day.date === row.day); if (!item) continue;
    if (row.event_type === 'widget_impression') item.impressions = num(row.n);
    else if (row.event_type === 'contact_menu_open') item.menuOpens = num(row.n);
    else if (row.event_type === 'ai_chat_open') item.aiChatOpens = num(row.n);
  }
  for (const row of db.prepare(`SELECT substr(created_at,1,10) AS day, COUNT(*) AS n FROM analytics_events
    WHERE bot_id IN (${ph}) AND created_at >= ? AND created_at <= ? AND event_type = 'contact_click' GROUP BY day`).all(...ids, from, to)) {
    const item = daily.find(day => day.date === row.day); if (item) item.clicks = num(row.n);
  }
  return {
    ...empty,
    aiConversations: periodMetrics(ids, from, to).totalConversations,
    channelClickRate: empty.menuOpens > 0 ? Math.round(empty.channelClicks / empty.menuOpens * 1000) / 10 : null,
    aiOpenRate: empty.impressions > 0 ? Math.round(empty.aiChatOpens / empty.impressions * 1000) / 10 : null,
    channels: channelList, daily, hourly: hours,
    pages: [...pages.entries()].map(([url, clicks]) => ({ url, clicks })).sort((a, b) => b.clicks - a.clicks).slice(0, 10),
    devices: [...devices.values()]
  };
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
  const contactWidget = contactWidgetAnalytics(ids, from, to, selected);
  res.json({
    range: { from, to }, scope: req.query.botId ? 'bot' : 'workspace',
    metrics: overall, perBot, timeseries: dateSeries(ids, from, to),
    topQuestions: topQuestions(ids, from, to),
    unansweredQuestions: unansweredQuestions(ids, from, to),
    recentErrors: recentErrors(ids, from, to),
    contactChannels: contactChannels(ids, from, to),
    contactWidget,
    definitions: {
      positiveRate: 'Số lượt đánh giá thích chia cho tổng lượt thích và không thích trong kỳ. Không phải tỷ lệ giải quyết thành công.',
      averageResponseTime: 'Thời gian trung bình của các lần gọi nhà cung cấp AI thành công; không gồm phản hồi dự phòng không gọi AI.',
      estimatedCost: 'Số token nhà cung cung cấp trả về nhân đơn giá ước tính trong Settings → Bảng giá AI.',
      unanswered: 'Câu trả lời dự phòng do không tìm thấy nguồn kiến thức phù hợp hoặc do model xác nhận không đủ thông tin.',
      contactWidget: 'Lượt hiển thị widget là số lần widget thực sự được render trên trang; lượt mở danh sách là số lần menu liên hệ được mở; lượt click kênh là số lần khách bấm một kênh. Tỷ lệ click kênh = click kênh / lượt mở danh sách trong kỳ, không phải số tin nhắn thành công qua nền tảng bên ngoài. Hội thoại AI là số cuộc hội thoại thực tế trong bảng conversations.',
      aiOpens: 'Lượt mở AI Chatbot đếm sự kiện mở cửa sổ chat; chỉ các cuộc hội thoại thực tế mới được tính vào conversations và không suy diễn từ lượt click.',
      timeBucket: 'Phân bổ theo ngày và giờ dùng múi giờ UTC của máy chủ.'
    }
  });
});

export default router;
