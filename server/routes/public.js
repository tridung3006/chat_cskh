import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { db, nowIso, transaction } from '../db.js';
import { newId, randomToken, sha256, safeEqualText } from '../crypto.js';
import { ApiError, clientIp, consumeRateLimit, originFromRequest, sanitizeErrorMessage } from '../security.js';
import { publicWidgetConfig } from '../bot-config.js';
import { contactWidgetAiAllowed } from '../../shared/contact-widget.js';
import { getPublishedConfig } from '../bot-service.js';
import { searchBotKnowledge, publicSources, adminSources } from '../rag.js';
import { insertMessage, runModelTurn, recordFallbackReply } from '../chat.js';
import { validateLeadValues } from '../../shared/lead-capture.js';
import { findLeadBySubmission, getConsentVersionRow, createLeadSubmission, attemptLeadEmail } from '../lead-service.js';

const router = express.Router();
const configCache = new Map();
const CONFIG_TTL_MS = 5 * 60 * 1000;

function cachedPublishedConfig(bot) {
  const key = `${bot.id}:${bot.published_version}`;
  const hit = configCache.get(key);
  if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit.value;
  const value = getPublishedConfig(bot);
  if (value) {
    configCache.set(key, { at: Date.now(), value });
    if (configCache.size > 250) configCache.delete(configCache.keys().next().value);
  }
  return value;
}

function setCors(req, res, origin) {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
}

router.get('/assets/:widgetId/:assetId', async (req, res, next) => {
  try {
    const bot = db.prepare('SELECT id FROM bots WHERE widget_id = ?').get(req.params.widgetId);
    if (!bot) return res.status(404).end();
    const asset = db.prepare('SELECT * FROM bot_assets WHERE id = ? AND bot_id = ?').get(req.params.assetId, bot.id);
    if (!asset) return res.status(404).end();
    const file = path.join(config.dataDir, 'uploads', bot.id, asset.file_name);
    const data = await fs.readFile(file);
    res.setHeader('Content-Type', asset.mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(data);
  } catch (error) { next(error); }
});

// Cổng kiểm tra origin cho mọi API công khai của widget. CORS chỉ là lớp trình duyệt;
// danh sách domain được kiểm tra ở backend cho cả request không phải trình duyệt.
router.use('/widget/:widgetId', (req, res, next) => {
  const widgetId = String(req.params.widgetId || '');
  const bot = db.prepare('SELECT * FROM bots WHERE widget_id = ?').get(widgetId);
  if (!bot) return next(new ApiError(404, 'WIDGET_NOT_FOUND', 'Widget không tồn tại.'));
  const origin = originFromRequest(req);
  if (!origin) return next(new ApiError(403, 'MISSING_ORIGIN', 'Không xác định được website gọi widget.'));
  const domain = db.prepare('SELECT * FROM bot_domains WHERE bot_id = ? AND origin = ?').get(bot.id, origin);
  if (!domain) return next(new ApiError(403, 'DOMAIN_NOT_ALLOWED', 'Domain này chưa được phép sử dụng chatbot.'));
  setCors(req, res, origin);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (bot.status !== 'active') return next(new ApiError(403, 'BOT_INACTIVE', 'Chatbot hiện đang tạm dừng.'));
  if (!bot.published_version) return next(new ApiError(403, 'BOT_NOT_PUBLISHED', 'Chatbot chưa được publish.'));
  const published = cachedPublishedConfig(bot);
  if (!published) return next(new ApiError(503, 'BOT_CONFIG_UNAVAILABLE', 'Cấu hình chatbot tạm thời không khả dụng.'));
  req.publicBot = bot;
  req.publicOrigin = origin;
  req.publicConfig = published;
  db.prepare('UPDATE bot_domains SET last_connected_at = ? WHERE bot_id = ? AND origin = ?').run(nowIso(), bot.id, origin);
  next();
});

function publicPageUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 1000) return '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

function visitorIdFrom(value) {
  const visitorId = String(value || '');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(visitorId)) throw new ApiError(400, 'INVALID_VISITOR', 'Mã phiên khách không hợp lệ.');
  return visitorId;
}

function submissionIdFrom(value) {
  const submissionId = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(submissionId)) throw new ApiError(400, 'INVALID_SUBMISSION_ID', 'Mã phiên gửi thông tin không hợp lệ.');
  return submissionId;
}

function limitOrThrow(key, limit, windowSeconds, message = 'Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ít phút.') {
  const result = consumeRateLimit(key, limit, windowSeconds);
  if (!result.allowed) {
    const error = new ApiError(429, 'RATE_LIMITED', message);
    error.retryAfter = result.retryAfter;
    throw error;
  }
}

function enforceBotBudget(bot) {
  const monthStart = new Date();
  const start = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), 1)).toISOString();
  const usage = db.prepare(`SELECT COUNT(*) AS calls, COALESCE(SUM(cost_usd), 0) AS cost FROM usage_logs
    WHERE bot_id = ? AND is_playground = 0 AND created_at >= ?`).get(bot.id, start);
  if (bot.monthly_request_limit > 0 && usage.calls >= bot.monthly_request_limit) {
    throw new ApiError(429, 'USAGE_LIMIT_EXCEEDED', 'Chatbot đã đạt giới hạn số lượt sử dụng trong tháng. Vui lòng quay lại sau hoặc liên hệ bộ phận hỗ trợ.');
  }
  if (bot.monthly_budget_usd > 0 && Number(usage.cost) >= bot.monthly_budget_usd) {
    throw new ApiError(429, 'BUDGET_EXCEEDED', 'Chatbot đã đạt ngân sách AI trong tháng. Vui lòng quay lại sau hoặc liên hệ bộ phận hỗ trợ.');
  }
}

function verifyConversation(row, token, visitorId = null) {
  if (!row || !row.visitor_token_hash || !safeEqualText(sha256(String(token || '')), row.visitor_token_hash)) {
    throw new ApiError(403, 'INVALID_CONVERSATION', 'Không có quyền truy cập cuộc hội thoại này.');
  }
  if (visitorId && row.visitor_id !== visitorId) throw new ApiError(403, 'INVALID_CONVERSATION', 'Không có quyền truy cập cuộc hội thoại này.');
}

router.get('/widget/:widgetId/config', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(publicWidgetConfig(req.publicConfig, { widgetId: req.publicBot.widget_id, publishedVersion: req.publicBot.published_version }, '/api/public/assets'));
});

router.post('/widget/:widgetId/chat', express.json({ limit: '64kb' }), async (req, res, next) => {
  try {
    const bot = req.publicBot;
    const cfg = req.publicConfig;
    if (!contactWidgetAiAllowed(cfg.appearance?.contactWidget)) {
      throw new ApiError(403, cfg.appearance?.contactWidget?.mode === 'contact_only' ? 'CONTACT_ONLY_MODE' : 'AI_DISABLED', 'Chatbot này hiện không sử dụng trợ lý AI. Vui lòng chọn một kênh liên hệ khác.');
    }
    const body = req.body || {};
    const question = typeof body.message === 'string' ? body.message.trim().replace(/\0/g, '') : '';
    if (question.length < 2 || question.length > 1000) throw new ApiError(400, 'INVALID_MESSAGE', 'Câu hỏi phải từ 2 đến 1000 ký tự.');
    const visitorId = visitorIdFrom(body.visitorId);
    const ip = clientIp(req);
    limitOrThrow(`chat:ip:${bot.id}:${ip}`, config.chatPerIpMinute, 60);
    limitOrThrow(`chat:visitor:${bot.id}:${visitorId}`, config.chatPerSessionMinute, 60, 'Bạn gửi tin nhắn quá nhanh. Vui lòng chờ một chút rồi thử lại.');
    limitOrThrow(`chat:bot:${bot.id}`, config.chatPerBotMinute, 60, 'Chatbot đang phục vụ nhiều khách. Vui lòng thử lại sau ít phút.');
    enforceBotBudget(bot);

    let conversationId = body.conversationId ? String(body.conversationId) : null;
    let tokenOut = null;
    if (conversationId) {
      const existing = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 0').get(conversationId, bot.id);
      if (!existing) throw new ApiError(403, 'INVALID_CONVERSATION', 'Không có quyền truy cập cuộc hội thoại này.');
      verifyConversation(existing, body.token, visitorId);
    } else {
      conversationId = newId();
      const visitorToken = randomToken(24);
      tokenOut = visitorToken;
      const t = nowIso();
      db.prepare(`INSERT INTO conversations(id, bot_id, visitor_id, visitor_token_hash, website_url, page_url, status, started_at, last_message_at)
        VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`)
        .run(conversationId, bot.id, visitorId, sha256(visitorToken), req.publicOrigin, publicPageUrl(body.pageUrl), t, t);
    }
    const userMessage = insertMessage({ botId: bot.id, conversationId, role: 'user', content: question });
    const results = searchBotKnowledge(bot, question, 6);
    const stream = body.stream === true;
    const showSources = cfg.conversation.showSources !== false;
    const publicResultSources = showSources ? publicSources(results) : [];
    // Khi ẩn phía khách, lịch sử quản trị vẫn giữ nguồn đã truy xuất để đối soát.
    const sourcesForStorage = showSources ? publicResultSources : adminSources(results);
    let payload;
    if (!results.length) {
      const fallback = recordFallbackReply({ bot, conversationId, userMessageId: userMessage.id, fallbackMessage: cfg.conversation.fallbackMessage, sourcesForMessage: [] });
      payload = { ...fallback, sources: [] };
    } else if (!stream) {
      const result = await runModelTurn({
        bot, configValue: cfg, conversationId, userMessageId: userMessage.id, question, results,
        isPlayground: false, persist: true, sourcesForMessage: sourcesForStorage
      });
      payload = { ...result, sources: result.ok ? publicResultSources : [] };
    }
    if (stream) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      const send = (event, data) => {
        if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      send('start', { conversationId, token: tokenOut || undefined, userMessageId: userMessage.id, sources: publicResultSources });
      if (!results.length) {
        send('delta', { text: cfg.conversation.fallbackMessage });
        send('done', { messageId: payload.messageId, unanswered: true, usage: { inputTokens: null, outputTokens: null, costUsd: 0, latencyMs: 0, model: '', provider: null } });
        res.end();
        return;
      }
      const result = await runModelTurn({
        bot, configValue: cfg, conversationId, userMessageId: userMessage.id, question, results,
        onToken: text => send('delta', { text }), isPlayground: false, persist: true, sourcesForMessage: sourcesForStorage
      });
      if (result.ok) {
        send('done', {
          messageId: result.messageId, unanswered: result.unanswered || false,
          cacheHit: Boolean(result.cacheHit),
          usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens, cachedInputTokens: result.cachedInputTokens || 0, cacheCreationInputTokens: result.cacheCreationInputTokens || 0, costUsd: result.costUsd, latencyMs: result.latencyMs, model: result.model, reportedModel: result.reportedModel || null, provider: result.provider }
        });
      } else {
        send('error', { code: result.error.code, message: result.error.message, retryable: result.error.retryable !== false, messageId: result.messageId });
      }
      res.end();
      return;
    }
    res.json({
      conversationId, token: tokenOut || undefined, userMessageId: userMessage.id,
      result: payload
    });
  } catch (error) { next(error); }
});

router.post('/widget/:widgetId/leads', express.json({ limit: '64kb' }), async (req, res, next) => {
  try {
    const bot = req.publicBot;
    const cfg = req.publicConfig;
    const leadConfig = cfg.leadCapture;
    if (!leadConfig?.enabled) throw new ApiError(403, 'LEAD_CAPTURE_DISABLED', 'Chatbot này hiện không nhận thông tin tư vấn.');
    const body = req.body || {};
    const visitorId = visitorIdFrom(body.visitorId);
    const submissionId = submissionIdFrom(body.submissionId);
    if (body.consentAccepted !== true) throw new ApiError(400, 'CONSENT_REQUIRED', 'Bạn cần chủ động đồng ý xử lý dữ liệu cá nhân trước khi gửi thông tin.');
    if (body.consentVersion !== undefined && Number(body.consentVersion) !== Number(bot.published_version)) {
      throw new ApiError(409, 'CONSENT_VERSION_CHANGED', 'Nội dung đồng ý đã thay đổi. Vui lòng tải lại trang và xem lại trước khi gửi.');
    }
    const consentVersion = getConsentVersionRow(bot.id, bot.published_version);
    if (!consentVersion) throw new ApiError(503, 'LEAD_CAPTURE_UNAVAILABLE', 'Biểu mẫu nhận thông tin chưa sẵn sàng. Vui lòng thử lại sau.');
    const existing = findLeadBySubmission(bot.id, submissionId);
    if (existing) return res.status(200).json({ ok: true, duplicate: true, leadCode: existing.lead_code, message: leadConfig.successMessage });

    const ip = clientIp(req);
    limitOrThrow(`lead:ip:${bot.id}:${ip}`, config.leadPerIpTenMinutes, 600, 'Bạn gửi thông tin quá nhiều lần. Vui lòng thử lại sau ít phút.');
    limitOrThrow(`lead:visitor:${bot.id}:${visitorId}`, config.leadPerVisitorTenMinutes, 600, 'Bạn gửi thông tin quá nhanh. Vui lòng thử lại sau ít phút.');
    limitOrThrow(`lead:bot:${bot.id}`, config.leadPerBotTenMinutes, 600, 'Chatbot đang nhận nhiều yêu cầu. Vui lòng thử lại sau ít phút.');

    const validation = validateLeadValues(leadConfig.fields, body.data);
    if (!validation.ok) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Vui lòng kiểm tra lại các thông tin đã nhập.', fieldErrors: validation.errors });
    }
    const lead = createLeadSubmission({
      botId: bot.id, consentVersion, submissionId, values: validation.values, snapshots: validation.snapshots
    });
    await attemptLeadEmail(lead.id);
    res.status(201).json({ ok: true, leadCode: lead.lead_code, message: leadConfig.successMessage });
  } catch (error) { next(error); }
});

router.get('/widget/:widgetId/conversations/:conversationId', (req, res) => {
  const bot = req.publicBot;
  const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 0').get(req.params.conversationId, bot.id);
  if (!row) throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy cuộc hội thoại.');
  verifyConversation(row, req.query.token, String(req.query.visitorId || '') || null);
  const feedbackRows = db.prepare('SELECT message_id, rating FROM feedback WHERE conversation_id = ?').all(row.id);
  const feedbackMap = new Map(feedbackRows.map(f => [f.message_id, f.rating]));
  const showSources = req.publicConfig.conversation.showSources !== false;
  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND bot_id = ? ORDER BY rowid').all(row.id, bot.id).map(m => {
    let sources = [];
    try { sources = JSON.parse(m.sources_json || '[]') || []; } catch {}
    return {
      id: m.id, role: m.role, content: m.content, createdAt: m.created_at,
      sources: showSources ? sources.map(s => ({ id: String(s.id), title: s.title, url: s.url, official: Boolean(s.official) })) : [],
      errorCode: m.error_code || null, errorMessage: m.error_message || '',
      feedback: feedbackMap.get(m.id) || null, parentMessageId: m.parent_message_id || null
    };
  });
  res.json({ conversation: { id: row.id, createdAt: row.started_at, pageUrl: row.page_url || '' }, messages });
});

router.post('/widget/:widgetId/feedback', express.json({ limit: '16kb' }), (req, res) => {
  const bot = req.publicBot;
  const rating = Number(req.body?.rating);
  if (![1, -1].includes(rating)) throw new ApiError(400, 'INVALID_RATING', 'Đánh giá không hợp lệ.');
  const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 0').get(String(req.body?.conversationId || ''), bot.id);
  verifyConversation(row, req.body?.token);
  const message = db.prepare("SELECT * FROM messages WHERE id = ? AND conversation_id = ? AND bot_id = ? AND role = 'assistant'").get(String(req.body?.messageId || ''), row.id, bot.id);
  if (!message || message.error_code) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'Không tìm thấy câu trả lời để đánh giá.');
  const t = nowIso();
  transaction(() => {
    db.prepare(`INSERT INTO feedback(bot_id, conversation_id, message_id, rating, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(message_id) DO UPDATE SET rating = excluded.rating, created_at = excluded.created_at`)
      .run(bot.id, row.id, message.id, rating, t);
    db.prepare('UPDATE conversations SET rating = ? WHERE id = ? AND bot_id = ?').run(rating, row.id, bot.id);
    if (rating === -1) db.prepare("UPDATE conversations SET status = 'needs_support' WHERE id = ? AND bot_id = ?").run(row.id, bot.id);
  });
  res.json({ ok: true, rating });
});

router.post('/widget/:widgetId/events', express.json({ limit: '16kb' }), (req, res) => {
  const bot = req.publicBot;
  limitOrThrow(`events:ip:${bot.id}:${clientIp(req)}`, 120, 60);
  const allowed = new Set([
    'contact_click', 'widget_impression', 'contact_menu_open', 'contact_menu_close',
    'ai_chat_open', 'ai_chat_close', 'widget_open', 'widget_close', 'auto_open'
  ]);
  const eventType = String(req.body?.event || '');
  if (!allowed.has(eventType)) throw new ApiError(400, 'INVALID_EVENT', 'Loại sự kiện không hợp lệ.');
  let visitorId = null;
  try { visitorId = String(req.body?.visitorId || '').slice(0, 80); } catch {}
  if (visitorId && !/^[A-Za-z0-9_-]{8,80}$/.test(visitorId)) visitorId = null;
  let conversationId = null;
  if (req.body?.conversationId) {
    const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 0').get(String(req.body.conversationId), bot.id);
    if (row) {
      try { verifyConversation(row, req.body?.token); conversationId = row.id; } catch {}
    }
  }
  const meta = {};
  const rawDevice = String(req.body?.device || '');
  if (['desktop', 'mobile'].includes(rawDevice)) meta.device = rawDevice;
  if (eventType === 'contact_click') {
    meta.channelId = String(req.body?.channelId || req.body?.channel || 'custom').slice(0, 80);
    meta.channel = meta.channelId;
    meta.channelName = String(req.body?.channelName || req.body?.label || 'Liên hệ').slice(0, 120);
    meta.type = String(req.body?.channelType || req.body?.actionType || '').slice(0, 30);
    meta.actionType = String(req.body?.actionType || req.body?.channelType || '').slice(0, 30);
    meta.label = String(req.body?.label || req.body?.channelName || 'Liên hệ').slice(0, 120);
  }
  if (eventType === 'auto_open') meta.seconds = Number(req.body?.seconds) || 0;
  db.prepare('INSERT INTO analytics_events(bot_id, conversation_id, visitor_id, event_type, metadata_json, page_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(bot.id, conversationId, visitorId, eventType, JSON.stringify(meta), publicPageUrl(req.body?.pageUrl), nowIso());
  res.json({ ok: true });
});

router.use((req, _res, next) => next(new ApiError(404, 'API_NOT_FOUND', 'API công khai không tồn tại.')));

export default router;
