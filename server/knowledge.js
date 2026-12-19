import { config } from './config.js';
import { db, nowIso, transaction, parseJson, audit } from './db.js';
import { newId } from './crypto.js';
import { ApiError, normalizeWebsiteUrl, sanitizeErrorMessage } from './security.js';
import { crawlFromUrl, fetchSpecificUrls, crawlSitemap, resolveFetchTarget } from './crawler.js';
import { splitText } from './text.js';

const SOURCE_TYPES = new Set(['crawl', 'urls', 'sitemap', 'file', 'text', 'faq']);
const queues = new Map();

function text(value, max) {
  return typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';
}

function sourceError(message) {
  return new ApiError(400, 'INVALID_SOURCE', message);
}

function sameOriginOrThrow(target, websiteUrl, message) {
  let url;
  try { url = new URL(target, websiteUrl); } catch { throw sourceError(message); }
  let site;
  try { site = new URL(websiteUrl); } catch { throw sourceError('Website của chatbot không hợp lệ.'); }
  if (url.origin !== site.origin) throw sourceError(message);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw sourceError(message);
  url.hash = '';
  return url.href;
}

async function validatePublicUrl(raw, label) {
  let url;
  try { url = new URL(text(raw, 1000)); } catch { throw sourceError(`${label} không hợp lệ.`); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw sourceError(`${label} phải là URL công khai không chứa thông tin đăng nhập.`);
  try { await resolveFetchTarget(url.href, { requireHttps: true }); }
  catch (error) { throw sourceError(`${label} không hợp lệ hoặc trỏ tới mạng nội bộ: ${error.message}`); }
  return url.href;
}

function validateFaq(items) {
  if (!Array.isArray(items) || !items.length) throw sourceError('Cần ít nhất một cặp câu hỏi và câu trả lời.');
  if (items.length > 200) throw sourceError('Một nguồn FAQ tối đa 200 cặp câu hỏi.');
  return items.map((item, index) => {
    const question = text(item?.question, 500);
    const answer = text(item?.answer, 10_000);
    if (!question || !answer) throw sourceError(`FAQ thứ ${index + 1} cần đủ câu hỏi và câu trả lời.`);
    return { question, answer };
  });
}

export async function normalizeSourceInput(bot, input, existing = null) {
  const type = existing?.type || input?.type;
  if (!SOURCE_TYPES.has(type)) throw sourceError('Loại nguồn dữ liệu không hợp lệ.');
  const src = input?.config && typeof input.config === 'object' ? input.config : (input || {});
  let sourceConfig = {};
  let name = text(input?.name, 120);
  let baseUrl = bot.website_url;

  if (type === 'crawl') {
    let startUrl;
    try { startUrl = sameOriginOrThrow(src.startUrl || bot.website_url, bot.website_url, 'URL bắt đầu crawl phải thuộc cùng domain với website của chatbot.'); }
    catch (error) { throw sourceError(error.message); }
    sourceConfig = {
      startUrl,
      maxPages: Math.max(1, Math.min(config.indexMaxPages, Number(src.maxPages) || 25)),
      maxDepth: Math.max(0, Math.min(5, Number(src.maxDepth) || 2)),
      respectRobots: src.respectRobots !== false
    };
    name ||= `Website · ${new URL(baseUrl).hostname}`;
  } else if (type === 'urls') {
    const rawUrls = Array.isArray(src.urls) ? src.urls : String(src.urls || '').split(/\r?\n/);
    const cleaned = [...new Set(rawUrls.map(v => text(v, 1000)).filter(Boolean))];
    if (!cleaned.length) throw sourceError('Cần ít nhất một URL cụ thể.');
    if (cleaned.length > 20) throw sourceError('Mỗi nguồn URL tối đa 20 địa chỉ.');
    for (const value of cleaned) await validatePublicUrl(value, 'URL');
    sourceConfig = { urls: cleaned };
    name ||= `URL cụ thể (${cleaned.length})`;
  } else if (type === 'sitemap') {
    const sitemapUrl = sameOriginOrThrow(src.sitemapUrl || new URL('/sitemap.xml', bot.website_url).href, bot.website_url, 'Sitemap phải thuộc cùng domain với website của chatbot.');
    try {
      const url = new URL(sitemapUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch { throw sourceError('URL sitemap không hợp lệ.'); }
    sourceConfig = { sitemapUrl, maxUrls: Math.max(1, Math.min(config.indexMaxPages, Number(src.maxUrls) || 50)) };
    name ||= `Sitemap · ${new URL(sitemapUrl).hostname}`;
  } else if (type === 'text') {
    const content = text(src.content, 500_000);
    if (content.length < 10) throw sourceError('Nội dung nhập tay phải có ít nhất 10 ký tự.');
    sourceConfig = { title: text(src.title, 200) || text(input?.name, 120) || 'Nội dung nhập tay', content };
    name ||= sourceConfig.title;
  } else if (type === 'faq') {
    const items = validateFaq(src.items ?? src.faq);
    sourceConfig = { items };
    name ||= 'FAQ';
  } else if (type === 'file') {
    sourceConfig = existing?.config || {
      fileName: text(src.fileName, 180),
      mime: text(src.mime, 100),
      size: Number(src.size) || 0,
      truncated: Boolean(src.truncated)
    };
    name ||= sourceConfig.fileName || existing?.name || 'Tệp kiến thức';
  }
  return { type, name: name.slice(0, 120), config: sourceConfig, isOfficial: input?.isOfficial === true || input?.isOfficial === 1 };
}

function mapSource(row) {
  if (!row) return null;
  return {
    id: row.id,
    botId: row.bot_id,
    type: row.type,
    name: row.name,
    enabled: Boolean(row.enabled),
    isOfficial: Boolean(row.is_official),
    config: parseJson(row.config_json, {}),
    hasContent: Boolean(row.content_json),
    status: row.status,
    lastError: row.last_error || '',
    lastWarning: row.last_warning || '',
    lastIndexedAt: row.last_indexed_at,
    chunkCount: row.chunk_count || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    botId: row.bot_id,
    type: row.type,
    status: row.status,
    sourceIds: parseJson(row.source_ids_json, []),
    progress: row.progress,
    total: row.total,
    processed: row.processed,
    error: row.error || '',
    createdBy: row.created_by,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  };
}

export function getKnowledgeSource(botId, sourceId) {
  return db.prepare('SELECT * FROM knowledge_sources WHERE id = ? AND bot_id = ?').get(sourceId, botId);
}

export function listKnowledgeSources(botId) {
  return db.prepare('SELECT * FROM knowledge_sources WHERE bot_id = ? ORDER BY created_at DESC').all(botId).map(mapSource);
}

export async function createKnowledgeSource(bot, input, user, { enqueue = true } = {}) {
  const normalized = await normalizeSourceInput(bot, input);
  const id = newId();
  const t = nowIso();
  db.prepare(`INSERT INTO knowledge_sources(id, bot_id, type, name, enabled, is_official, config_json, status, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, 'pending', ?, ?, ?)`)
    .run(id, bot.id, normalized.type, normalized.name, normalized.isOfficial ? 1 : 0, JSON.stringify(normalized.config), user?.id || null, t, t);
  audit({ userId: user?.id, botId: bot.id, action: 'knowledge.source.create', entityType: 'knowledge_source', entityId: id, details: { type: normalized.type, name: normalized.name } });
  const job = enqueue ? enqueueIndexJob(bot.id, { type: 'source', sourceIds: [id], createdBy: user?.id || null }) : null;
  return { source: mapSource(getKnowledgeSource(bot.id, id)), job };
}

export function createFileKnowledgeSource(bot, { name, fileName, mime, size, text: content, truncated = false, isOfficial = false }, user) {
  const docs = [{ title: name || fileName, url: '', text: content }];
  const id = newId();
  const t = nowIso();
  const sourceName = (text(name, 120) || fileName || 'Tệp kiến thức').slice(0, 120);
  db.prepare(`INSERT INTO knowledge_sources(id, bot_id, type, name, enabled, is_official, config_json, content_json, status, last_warning, created_by, created_at, updated_at)
    VALUES (?, ?, 'file', ?, 1, ?, ?, ?, 'pending', ?, ?, ?, ?)`)
    .run(id, bot.id, sourceName, isOfficial ? 1 : 0, JSON.stringify({ fileName, mime, size, truncated }), JSON.stringify(docs),
      truncated ? 'Tệp dài đã được cắt bớt để bảo đảm giới hạn lập chỉ mục.' : null, user?.id || null, t, t);
  audit({ userId: user?.id, botId: bot.id, action: 'knowledge.source.upload', entityType: 'knowledge_source', entityId: id, details: { fileName, mime, size } });
  const job = enqueueIndexJob(bot.id, { type: 'source', sourceIds: [id], createdBy: user?.id || null });
  return { source: mapSource(getKnowledgeSource(bot.id, id)), job };
}

export async function updateKnowledgeSource(bot, sourceId, input, user) {
  const existing = getKnowledgeSource(bot.id, sourceId);
  if (!existing) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Không tìm thấy nguồn kiến thức.');
  const hasConfigChange = input && (Object.hasOwn(input, 'config') || Object.hasOwn(input, 'name') || Object.hasOwn(input, 'isOfficial') || Object.hasOwn(input, 'type'));
  let nextEnabled = existing.enabled ? 1 : 0;
  if (input && Object.hasOwn(input, 'enabled')) nextEnabled = input.enabled ? 1 : 0;
  let normalized = null;
  if (hasConfigChange) {
    normalized = await normalizeSourceInput(bot, { ...input, type: existing.type }, existing);
    db.prepare(`UPDATE knowledge_sources SET name = ?, config_json = ?, is_official = ?, updated_at = ? WHERE id = ? AND bot_id = ?`)
      .run(normalized.name, JSON.stringify(normalized.config), normalized.isOfficial ? 1 : 0, nowIso(), sourceId, bot.id);
  }
  if (Object.hasOwn(input || {}, 'enabled')) {
    db.prepare('UPDATE knowledge_sources SET enabled = ?, status = ?, updated_at = ? WHERE id = ? AND bot_id = ?')
      .run(nextEnabled, nextEnabled ? 'pending' : 'disabled', nowIso(), sourceId, bot.id);
  }
  let job;
  if (hasConfigChange || !nextEnabled) job = enqueueIndexJob(bot.id, { type: nextEnabled ? 'source' : 'rebuild', sourceIds: nextEnabled ? [sourceId] : [], createdBy: user?.id || null });
  else if (input && Object.hasOwn(input, 'enabled') && nextEnabled) {
    const hasContent = Boolean(getKnowledgeSource(bot.id, sourceId)?.content_json);
    job = enqueueIndexJob(bot.id, { type: hasContent ? 'rebuild' : 'source', sourceIds: hasContent ? [] : [sourceId], createdBy: user?.id || null });
  }
  audit({ userId: user?.id, botId: bot.id, action: 'knowledge.source.update', entityType: 'knowledge_source', entityId: sourceId, details: { enabled: Boolean(nextEnabled), configChanged: hasConfigChange } });
  return { source: mapSource(getKnowledgeSource(bot.id, sourceId)), job: job || latestJob(bot.id) };
}

export function deleteKnowledgeSource(bot, sourceId, user) {
  const existing = getKnowledgeSource(bot.id, sourceId);
  if (!existing) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Không tìm thấy nguồn kiến thức.');
  db.prepare('DELETE FROM knowledge_sources WHERE id = ? AND bot_id = ?').run(sourceId, bot.id);
  audit({ userId: user?.id, botId: bot.id, action: 'knowledge.source.delete', entityType: 'knowledge_source', entityId: sourceId, details: { type: existing.type, name: existing.name } });
  return { job: enqueueIndexJob(bot.id, { type: 'rebuild', sourceIds: [], createdBy: user?.id || null }) };
}

export function getKnowledgeSourcePreview(botId, sourceId) {
  const row = getKnowledgeSource(botId, sourceId);
  if (!row) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Không tìm thấy nguồn kiến thức.');
  const docs = parseJson(row.content_json, []);
  let remaining = 30_000;
  const previewDocs = [];
  for (const doc of docs) {
    if (remaining <= 0) break;
    const snippet = String(doc.text || '').slice(0, remaining);
    previewDocs.push({ title: doc.title || row.name, url: doc.url || '', text: snippet });
    remaining -= snippet.length;
  }
  return {
    source: mapSource(row),
    docs: previewDocs,
    totalDocuments: docs.length,
    totalCharacters: docs.reduce((sum, doc) => sum + String(doc.text || '').length, 0),
    truncated: remaining <= 0 && docs.reduce((sum, doc) => sum + String(doc.text || '').length, 0) > 30_000
  };
}

function truncateDocs(docs, maxChars) {
  let total = 0;
  const out = [];
  for (const doc of docs) {
    if (total >= maxChars) break;
    const raw = String(doc.text || '').replace(/\0/g, '').replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    const remaining = maxChars - total;
    const textValue = raw.slice(0, remaining);
    out.push({ title: String(doc.title || 'Nội dung').slice(0, 300), url: String(doc.url || '').slice(0, 1000), text: textValue });
    total += textValue.length;
  }
  return { docs: out, truncated: total >= maxChars };
}

async function extractSource(source, bot) {
  const srcConfig = parseJson(source.config_json, {});
  if (source.type === 'crawl') {
    return crawlFromUrl({
      startUrl: srcConfig.startUrl || bot.website_url,
      maxPages: srcConfig.maxPages || 25,
      maxDepth: srcConfig.maxDepth ?? 2,
      respectRobots: srcConfig.respectRobots !== false,
      sameOriginOnly: true
    });
  }
  if (source.type === 'urls') return fetchSpecificUrls(srcConfig.urls || []);
  if (source.type === 'sitemap') return crawlSitemap(srcConfig.sitemapUrl, { maxUrls: srcConfig.maxUrls || 50 });
  if (source.type === 'text') {
    return { docs: [{ title: srcConfig.title || source.name, url: bot.website_url, text: srcConfig.content || '' }], warning: null };
  }
  if (source.type === 'faq') {
    return {
      docs: (srcConfig.items || []).map(item => ({
        title: item.question,
        url: '',
        text: `Câu hỏi: ${item.question}\nTrả lời: ${item.answer}`
      })),
      warning: null
    };
  }
  if (source.type === 'file') {
    const docs = parseJson(source.content_json, []);
    if (!Array.isArray(docs) || !docs.length) throw new Error('Không có nội dung tệp để lập chỉ mục. Hãy tải lại tệp.');
    return { docs, warning: null };
  }
  throw new Error('Loại nguồn không được hỗ trợ.');
}

async function runJob(jobId) {
  const job = db.prepare('SELECT * FROM indexing_jobs WHERE id = ?').get(jobId);
  if (!job) return;
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(job.bot_id);
  if (!bot) return;
  db.prepare("UPDATE indexing_jobs SET status = 'running', started_at = ? WHERE id = ?").run(nowIso(), jobId);
  try {
    let sourceIds = parseJson(job.source_ids_json, []);
    if (job.type === 'full') sourceIds = db.prepare('SELECT id FROM knowledge_sources WHERE bot_id = ? AND enabled = 1').all(bot.id).map(r => r.id);
    if (job.type !== 'rebuild' && !sourceIds.length) throw new Error('Không có nguồn dữ liệu đang bật để lập chỉ mục.');
    db.prepare('UPDATE indexing_jobs SET total = ?, progress = 2 WHERE id = ?').run(sourceIds.length, jobId);
    let processed = 0;
    for (const sourceId of sourceIds) {
      const source = getKnowledgeSource(bot.id, sourceId);
      if (!source) { processed++; continue; }
      if (!source.enabled) {
        db.prepare("UPDATE knowledge_sources SET status = 'disabled', updated_at = ? WHERE id = ? AND bot_id = ?").run(nowIso(), sourceId, bot.id);
        processed++;
        db.prepare('UPDATE indexing_jobs SET processed = ?, progress = ? WHERE id = ?').run(processed, Math.min(80, Math.round(processed / Math.max(1, sourceIds.length) * 80)), jobId);
        continue;
      }
      db.prepare("UPDATE knowledge_sources SET status = 'processing', last_error = NULL, updated_at = ? WHERE id = ? AND bot_id = ?").run(nowIso(), sourceId, bot.id);
      try {
        const result = await extractSource(source, bot);
        const limited = truncateDocs(result.docs || [], config.indexMaxCharacters);
        if (!limited.docs.length) throw new Error('Không trích xuất được nội dung văn bản nào.');
        let warning = result.warning || null;
        if (limited.truncated) warning = [warning, 'Nội dung vượt giới hạn đã được rút gọn.'].filter(Boolean).join(' ');
        db.prepare(`UPDATE knowledge_sources SET content_json = ?, status = 'ready', last_error = NULL, last_warning = ?, last_indexed_at = ?, updated_at = ? WHERE id = ? AND bot_id = ?`)
          .run(JSON.stringify(limited.docs), warning, nowIso(), nowIso(), sourceId, bot.id);
      } catch (error) {
        const message = sanitizeErrorMessage(error?.message || 'Không trích xuất được nguồn dữ liệu.', 500);
        db.prepare("UPDATE knowledge_sources SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ? AND bot_id = ?").run(message, nowIso(), sourceId, bot.id);
        throw new Error(`Nguồn “${source.name}”: ${message}`);
      }
      processed++;
      db.prepare('UPDATE indexing_jobs SET processed = ?, progress = ? WHERE id = ?').run(processed, Math.max(2, Math.min(80, Math.round(processed / Math.max(1, sourceIds.length) * 80))), jobId);
    }
    db.prepare('UPDATE indexing_jobs SET progress = 86 WHERE id = ?').run(jobId);
    const sources = db.prepare('SELECT * FROM knowledge_sources WHERE bot_id = ? AND enabled = 1 ORDER BY created_at').all(bot.id);
    const generationId = newId();
    const chunkRows = [];
    const counts = new Map();
    for (const source of sources) {
      const docs = parseJson(source.content_json, []);
      if (!Array.isArray(docs)) continue;
      for (const doc of docs) {
        const title = String(doc.title || source.name).slice(0, 300);
        const url = String(doc.url || '').slice(0, 1000);
        const chunks = splitText(doc.text || '', 1100, 150, 1);
        chunks.forEach((chunk, index) => {
          chunkRows.push({ sourceId: source.id, chunkIndex: index, title, url, content: chunk, official: source.is_official ? 1 : 0 });
          counts.set(source.id, (counts.get(source.id) || 0) + 1);
        });
      }
    }
    transaction(() => {
      const createdAt = nowIso();
      db.prepare('INSERT INTO knowledge_generations(id, bot_id, chunk_count, note, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(generationId, bot.id, chunkRows.length, job.type, createdAt);
      const insertChunk = db.prepare(`INSERT INTO knowledge_chunks(bot_id, generation_id, source_id, chunk_index, title, url, content, official, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const row of chunkRows) insertChunk.run(bot.id, generationId, row.sourceId, row.chunkIndex, row.title, row.url, row.content, row.official, createdAt);
      db.prepare('UPDATE bots SET active_kb_generation = ?, updated_at = ? WHERE id = ?').run(generationId, createdAt, bot.id);
      const updateSource = db.prepare('UPDATE knowledge_sources SET chunk_count = ?, status = ?, last_indexed_at = COALESCE(last_indexed_at, ?), updated_at = ? WHERE id = ? AND bot_id = ?');
      for (const source of sources) {
        updateSource.run(counts.get(source.id) || 0, counts.get(source.id) ? 'ready' : source.status, createdAt, createdAt, source.id, bot.id);
      }
      db.prepare("UPDATE knowledge_sources SET chunk_count = 0, status = 'disabled', updated_at = ? WHERE bot_id = ? AND enabled = 0").run(createdAt, bot.id);
      db.prepare('DELETE FROM knowledge_generations WHERE bot_id = ? AND id != ?').run(bot.id, generationId);
      db.prepare("UPDATE indexing_jobs SET status = 'completed', progress = 100, processed = ?, error = NULL, finished_at = ? WHERE id = ?").run(sourceIds.length, createdAt, jobId);
    });
    audit({ userId: job.created_by, botId: bot.id, action: 'knowledge.index.completed', entityType: 'indexing_job', entityId: jobId, details: { generationId, chunks: chunkRows.length } });
  } catch (error) {
    const message = sanitizeErrorMessage(error?.message || 'Lập chỉ mục thất bại.', 800);
    db.prepare("UPDATE indexing_jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(message, nowIso(), jobId);
    audit({ userId: job.created_by, botId: bot.id, action: 'knowledge.index.failed', entityType: 'indexing_job', entityId: jobId, details: { error: message } });
  }
}

async function drainQueue(botId) {
  if (queues.get(botId)?.running) return;
  const state = queues.get(botId) || { ids: [], running: false };
  queues.set(botId, state);
  if (state.running) return;
  state.running = true;
  try {
    while (state.ids.length) {
      const id = state.ids.shift();
      await runJob(id);
    }
  } finally {
    state.running = false;
    if (!state.ids.length) queues.delete(botId);
  }
}

export function enqueueIndexJob(botId, { type = 'full', sourceIds = [], createdBy = null } = {}) {
  const id = newId();
  const t = nowIso();
  db.prepare(`INSERT INTO indexing_jobs(id, bot_id, type, status, source_ids_json, total, created_by, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?)`)
    .run(id, botId, type, JSON.stringify(sourceIds), sourceIds.length, createdBy, t);
  const state = queues.get(botId) || { ids: [], running: false };
  state.ids.push(id);
  queues.set(botId, state);
  setImmediate(() => { drainQueue(botId).catch(error => console.error(JSON.stringify({ event: 'index_queue_error', botId, message: error.message }))); });
  return mapJob(db.prepare('SELECT * FROM indexing_jobs WHERE id = ?').get(id));
}

export function latestJob(botId) {
  return mapJob(db.prepare('SELECT * FROM indexing_jobs WHERE bot_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(botId));
}

export function listJobs(botId, limit = 20) {
  return db.prepare('SELECT * FROM indexing_jobs WHERE bot_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(botId, limit).map(mapJob);
}

export function recoverInterruptedJobs() {
  const t = nowIso();
  db.prepare("UPDATE indexing_jobs SET status = 'failed', error = 'Tiến trình bị gián đoạn do khởi động lại. Hãy chạy lại.', finished_at = ? WHERE status IN ('queued','running')").run(t);
  db.prepare("UPDATE knowledge_sources SET status = 'pending', updated_at = ? WHERE status = 'processing'").run(t);
}

export function knowledgeSummary(bot) {
  const counts = db.prepare(`SELECT
      SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled,
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status IN ('pending','processing') AND enabled = 1 THEN 1 ELSE 0 END) AS working
    FROM knowledge_sources WHERE bot_id = ?`).get(bot.id);
  const activeJob = db.prepare("SELECT * FROM indexing_jobs WHERE bot_id = ? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1").get(bot.id);
  const chunkCount = bot.active_kb_generation
    ? db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunks WHERE bot_id = ? AND generation_id = ?').get(bot.id, bot.active_kb_generation).n
    : 0;
  let status = 'not_started';
  if (activeJob) status = 'indexing';
  else if (chunkCount > 0) status = counts.failed ? 'partial' : 'ready';
  else if (counts.total && counts.failed) status = 'failed';
  else if (counts.total && counts.enabled) status = 'pending';
  return {
    status,
    sourceCount: counts.total || 0,
    enabledCount: counts.enabled || 0,
    failedCount: counts.failed || 0,
    chunkCount,
    activeGeneration: bot.active_kb_generation || null,
    activeJob: mapJob(activeJob)
  };
}

export function clearBotKnowledge(botId) {
  db.prepare('UPDATE bots SET active_kb_generation = NULL, updated_at = ? WHERE id = ?').run(nowIso(), botId);
  db.prepare('DELETE FROM knowledge_generations WHERE bot_id = ?').run(botId);
  db.prepare("UPDATE knowledge_sources SET chunk_count = 0, status = 'pending', updated_at = ? WHERE bot_id = ? AND enabled = 1").run(nowIso(), botId);
}
