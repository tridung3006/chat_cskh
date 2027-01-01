import express from 'express';
import path from 'node:path';
import { config } from '../config.js';
import { db } from '../db.js';
import { ApiError, sanitizeErrorMessage } from '../security.js';
import { authorizeBot } from '../auth.js';
import { ah } from '../http.js';
import { searchBotKnowledge } from '../rag.js';
import { parseDocumentInWorker, validateFileSignature, ALLOWED_FILE_EXTENSIONS } from '../file-parser.js';
import {
  listKnowledgeSources, knowledgeSummary, getKnowledgeSource, getKnowledgeSourcePreview,
  createKnowledgeSource, updateKnowledgeSource, deleteKnowledgeSource, createFileKnowledgeSource,
  enqueueIndexJob, listJobs, latestJob, getKnowledgeSource as getSource
} from '../knowledge.js';

const router = express.Router({ mergeParams: true });

function botAccess(req, write = false) {
  return authorizeBot(req, req.params.botId, { write });
}

router.get('/', (req, res) => {
  const { bot } = botAccess(req);
  const recentJobs = listJobs(bot.id, 10);
  res.json({
    sources: listKnowledgeSources(bot.id),
    summary: knowledgeSummary(bot),
    jobs: recentJobs,
    activeJob: recentJobs.find(job => job.status === 'queued' || job.status === 'running') || null,
    limits: { uploadMaxBytes: config.uploadMaxBytes, uploadMaxFiles: config.knowledgeUploadMaxFiles }
  });
});

router.get('/search', (req, res) => {
  const { bot } = botAccess(req);
  const query = String(req.query.q || '').trim().slice(0, 300);
  if (!query) return res.json({ results: [] });
  const results = searchBotKnowledge(bot, query, 20).map(item => ({
    id: item.id, sourceId: item.sourceId, sourceName: item.sourceName, title: item.title, url: item.url,
    snippet: item.content.slice(0, 500), official: item.official, score: item.score
  }));
  res.json({ results });
});

router.get('/sources/:sourceId', (req, res) => {
  const { bot } = botAccess(req);
  res.json(getKnowledgeSourcePreview(bot.id, req.params.sourceId));
});

router.post('/sources', ah(async (req, res) => {
  const { bot } = botAccess(req, true);
  const result = await createKnowledgeSource(bot, req.body || {}, req.user);
  res.status(202).json(result);
}));

router.patch('/sources/:sourceId', ah(async (req, res) => {
  const { bot } = botAccess(req, true);
  const result = await updateKnowledgeSource(bot, req.params.sourceId, req.body || {}, req.user);
  res.json(result);
}));

router.delete('/sources/:sourceId', (req, res) => {
  const { bot } = botAccess(req, true);
  res.json(deleteKnowledgeSource(bot, req.params.sourceId, req.user));
});

router.post('/upload', express.raw({ type: ['application/octet-stream', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: config.uploadMaxBytes }), ah(async (req, res) => {
  const { bot } = botAccess(req, true);
  let fileName = '';
  try { fileName = path.basename(decodeURIComponent(String(req.headers['x-file-name'] || ''))).slice(0, 180); } catch {}
  const ext = path.extname(fileName).toLowerCase();
  if (!fileName || !ALLOWED_FILE_EXTENSIONS.has(ext)) throw new ApiError(400, 'UNSUPPORTED_FILE', 'Định dạng không được hỗ trợ. Hãy tải lên PDF, DOCX, XLSX, TXT, CSV hoặc Markdown.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ApiError(400, 'EMPTY_FILE', 'Tệp rỗng hoặc chưa được tải lên.');
  if (req.body.length > config.uploadMaxBytes) throw new ApiError(413, 'FILE_TOO_LARGE', 'Tệp vượt quá dung lượng cho phép.');
  if (!validateFileSignature(ext, req.body)) throw new ApiError(400, 'INVALID_FILE', 'Nội dung tệp không khớp định dạng hoặc tệp bị hỏng.');
  let parsed;
  try { parsed = await parseDocumentInWorker(ext, req.body); }
  catch (error) { throw new ApiError(422, 'FILE_PARSE_FAILED', sanitizeErrorMessage(error.message || 'Không đọc được tệp.', 300)); }
  if (!parsed.text || parsed.text.trim().length < 5) throw new ApiError(422, 'EMPTY_DOCUMENT', 'Tệp không có nội dung văn bản có thể sử dụng.');
  const mime = String(req.headers['x-file-type'] || 'application/octet-stream').slice(0, 100);
  const result = createFileKnowledgeSource(bot, {
    name: String(req.query.name || '').slice(0, 120) || fileName.replace(/\.[^.]+$/, ''),
    fileName, mime, size: req.body.length, text: parsed.text, truncated: parsed.truncated,
    isOfficial: req.query.isOfficial === '1' || req.query.isOfficial === 'true'
  }, req.user);
  res.status(202).json(result);
}));

router.post('/reindex', (req, res) => {
  const { bot } = botAccess(req, true);
  const sourceId = req.body?.sourceId ? String(req.body.sourceId) : null;
  if (sourceId) {
    const source = getSource(bot.id, sourceId);
    if (!source) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Không tìm thấy nguồn kiến thức.');
    if (!source.enabled) throw new ApiError(409, 'SOURCE_DISABLED', 'Nguồn đang tắt. Hãy bật nguồn trước khi lập chỉ mục.');
    res.status(202).json({ job: enqueueIndexJob(bot.id, { type: 'source', sourceIds: [sourceId], createdBy: req.user.id }) });
    return;
  }
  const enabled = db.prepare('SELECT COUNT(*) AS n FROM knowledge_sources WHERE bot_id = ? AND enabled = 1').get(bot.id).n;
  if (!enabled) throw new ApiError(409, 'NO_SOURCES', 'Chưa có nguồn dữ liệu đang bật để lập chỉ mục.');
  res.status(202).json({ job: enqueueIndexJob(bot.id, { type: 'full', createdBy: req.user.id }) });
});

router.get('/jobs/:jobId', (req, res) => {
  const { bot } = botAccess(req);
  const row = db.prepare('SELECT * FROM indexing_jobs WHERE id = ? AND bot_id = ?').get(req.params.jobId, bot.id);
  if (!row) throw new ApiError(404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ lập chỉ mục.');
  res.json({ job: latestJob(bot.id)?.id === row.id ? latestJob(bot.id) : { ...row, sourceIds: JSON.parse(row.source_ids_json || '[]') } });
});

router.post('/faq-from-message', ah(async (req, res) => {
  const { bot } = botAccess(req, true);
  const messageId = String(req.body?.messageId || '');
  const answer = String(req.body?.answer || '').trim().slice(0, 10_000);
  if (!messageId) throw new ApiError(400, 'INVALID_MESSAGE', 'Thiếu câu hỏi cần chuyển thành FAQ.');
  if (answer.length < 2) throw new ApiError(400, 'INVALID_ANSWER', 'Vui lòng nhập câu trả lời cho FAQ.');
  const message = db.prepare('SELECT * FROM messages WHERE id = ? AND bot_id = ?').get(messageId, bot.id);
  if (!message || message.role !== 'user') throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'Không tìm thấy câu hỏi trong chatbot này.');
  const question = message.content.trim().slice(0, 500);
  const result = await createKnowledgeSource(bot, {
    type: 'faq', name: `FAQ từ hội thoại · ${question.slice(0, 50)}`, isOfficial: true,
    config: { items: [{ question, answer }] }
  }, req.user);
  res.status(202).json(result);
}));

export default router;
