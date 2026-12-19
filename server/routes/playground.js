import express from 'express';
import { db, nowIso, parseJson } from '../db.js';
import { newId } from '../crypto.js';
import { ApiError } from '../security.js';
import { authorizeBot } from '../auth.js';
import { ah } from '../http.js';
import { getDraftConfig, getPublishedConfig, getBotRow } from '../bot-service.js';
import { searchBotKnowledge, adminSources } from '../rag.js';
import { insertMessage, runModelTurn, recordFallbackReply } from '../chat.js';
import { contactWidgetAiAllowed } from '../../shared/contact-widget.js';

const router = express.Router({ mergeParams: true });

function mapMessage(row) {
  return {
    id: row.id, role: row.role, content: row.content, createdAt: row.created_at, parentMessageId: row.parent_message_id,
    sources: parseJson(row.sources_json, []), inputTokens: row.input_tokens, outputTokens: row.output_tokens,
    latencyMs: row.latency_ms, provider: row.provider, model: row.model, costUsd: row.cost_usd,
    unanswered: Boolean(row.retrieval_miss), errorCode: row.error_code || null, errorMessage: row.error_message || ''
  };
}

router.post('/chat', ah(async (req, res) => {
  const { bot } = authorizeBot(req, req.params.botId, { write: true });
  if (bot.status === 'archived') throw new ApiError(409, 'ARCHIVED', 'Hãy khôi phục chatbot khỏi lưu trữ trước khi kiểm thử.');
  if (!contactWidgetAiAllowed(getDraftConfig(bot.id)?.appearance?.contactWidget)) throw new ApiError(409, 'CONTACT_ONLY_MODE', 'Chatbot đang ở chế độ Contact Only hoặc chưa bật kênh AI Chatbot. Playground không gọi nhà cung cấp AI.');
  const question = String(req.body?.message || '').trim().replace(/\0/g, '');
  if (question.length < 2 || question.length > 1000) throw new ApiError(400, 'INVALID_MESSAGE', 'Câu hỏi phải từ 2 đến 1000 ký tự.');
  let conversationId = req.body?.conversationId ? String(req.body.conversationId) : null;
  if (conversationId) {
    const conversation = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 1').get(conversationId, bot.id);
    if (!conversation) throw new ApiError(404, 'PLAYGROUND_NOT_FOUND', 'Cuộc trò chuyện thử không tồn tại. Hãy bắt đầu cuộc trò chuyện mới.');
  } else {
    conversationId = newId();
    const t = nowIso();
    db.prepare(`INSERT INTO conversations(id, bot_id, visitor_id, website_url, page_url, status, is_playground, started_at, last_message_at, metadata_json)
      VALUES (?, ?, 'playground', ?, 'playground://draft', 'open', 1, ?, ?, ?)`)
      .run(conversationId, bot.id, bot.website_url, t, t, JSON.stringify({ mode: 'playground' }));
  }
  const draftCfg = getDraftConfig(bot.id);
  const userMessage = insertMessage({ botId: bot.id, conversationId, role: 'user', content: question });
  const results = searchBotKnowledge(bot, question, 6);
  const sources = adminSources(results);
  let result;
  if (!results.length) {
    result = recordFallbackReply({ bot, conversationId, userMessageId: userMessage.id, fallbackMessage: draftCfg.conversation.fallbackMessage, sourcesForMessage: [] });
  } else {
    result = await runModelTurn({
      bot, configValue: draftCfg, conversationId, userMessageId: userMessage.id, question, results,
      isPlayground: true, persist: true, sourcesForMessage: sources
    });
  }
  let comparison = null;
  const compare = req.body?.compare === true || req.body?.compare === 'true';
  if (compare && bot.published_version) {
    const publishedCfg = getPublishedConfig(bot);
    if (publishedCfg) {
      if (!results.length) {
        comparison = {
          ok: true, answer: publishedCfg.conversation.fallbackMessage, sources: [], latencyMs: 0,
          inputTokens: null, outputTokens: null, costUsd: 0, provider: null, providerName: null,
          model: '', messageId: null, unanswered: true
        };
      } else {
        comparison = await runModelTurn({
          bot, configValue: publishedCfg, conversationId, userMessageId: userMessage.id, question, results,
          isPlayground: true, persist: false, sourcesForMessage: sources
        });
      }
      comparison.label = `Bản publish v${bot.published_version}`;
    }
  }
  const full = { ...result, sources };
  if (comparison) comparison = { ...comparison, sources: comparison.sources || sources };
  res.json({ conversationId, userMessage: { id: userMessage.id, role: 'user', content: question, createdAt: userMessage.createdAt }, result: full, comparison });
}));

router.get('/conversations/:conversationId', (req, res) => {
  const { bot } = authorizeBot(req, req.params.botId, { write: true });
  const conversation = db.prepare('SELECT * FROM conversations WHERE id = ? AND bot_id = ? AND is_playground = 1').get(req.params.conversationId, bot.id);
  if (!conversation) throw new ApiError(404, 'PLAYGROUND_NOT_FOUND', 'Cuộc trò chuyện thử không tồn tại.');
  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND bot_id = ? ORDER BY rowid').all(conversation.id, bot.id).map(mapMessage);
  res.json({ conversation: { id: conversation.id, createdAt: conversation.started_at, isPlayground: true }, messages });
});

export default router;
