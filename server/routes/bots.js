import express from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { db, nowIso, audit, parseJson } from '../db.js';
import { newId } from '../crypto.js';
import { ApiError, clientIp } from '../security.js';
import { requireAuth, requireRole, authorizeBot } from '../auth.js';
import { ah, requireJson } from '../http.js';
import {
  botListItems, serializeBot, createBot, updateBotMeta, setBotStatus, saveDraftConfig, publishBot,
  listVersions, getVersion, restoreVersion, duplicateBot, addDomain, removeDomain, installationInfo,
  deleteArchivedBot, getBotRow, getDraftConfig, assetUrls, auditLogs
} from '../bot-service.js';
import { getPublishedConfig } from '../bot-service.js';
import { resolveProviderForConfig, callProvider, ProviderError } from '../providers.js';
import { sanitizeErrorMessage } from '../security.js';
import { processLogoImage } from '../image-processor.js';
import { getBotAnswerCacheOverview } from '../answer-cache.js';

const router = express.Router();
router.use(requireAuth);

function access(req, write = false, manage = false) {
  return authorizeBot(req, req.params.id, { write, manage });
}

router.get('/', (req, res) => {
  res.json({ bots: botListItems(req.user) });
});

router.post('/', requireRole('owner', 'admin'), ah(async (req, res) => {
  requireJson(req);
  const providerId = req.body?.aiProviderId ? String(req.body.aiProviderId) : null;
  if (providerId && !db.prepare('SELECT 1 FROM ai_providers WHERE id = ?').get(providerId)) throw new ApiError(400, 'PROVIDER_NOT_FOUND', 'Nhà cung cấp AI không tồn tại.');
  let bot = createBot({
    name: req.body?.name,
    websiteUrl: req.body?.websiteUrl,
    aiProviderId: providerId,
    aiModel: req.body?.aiModel ? String(req.body.aiModel) : '',
    instructions: req.body?.instructions || null,
    appearance: req.body?.appearance || null
  }, req.user, clientIp(req));
  if (req.body?.config && typeof req.body.config === 'object') {
    saveDraftConfig(bot, req.body.config, req.user, clientIp(req));
    bot = getBotRow(bot.id);
  }
  res.status(201).json({ bot: serializeBot(bot, { accessLevel: 'editor', canManage: true }) });
}));

router.get('/:id/ai-cache', (req, res) => {
  access(req);
  res.json(getBotAnswerCacheOverview(req.params.id));
});

router.get('/:id', (req, res) => {
  const { bot, accessLevel, canManage } = access(req);
  const result = serializeBot(bot, { accessLevel, canManage });
  result.embedCode = installationInfo(req, bot).embedCode;
  res.json({ bot: result });
});

router.patch('/:id', requireRole('owner', 'admin'), (req, res) => {
  const { bot } = access(req, false, true);
  const updated = updateBotMeta(bot, req.body || {}, req.user, clientIp(req));
  res.json({ bot: serializeBot(updated, { accessLevel: 'editor', canManage: true }) });
});

router.post('/:id/status', (req, res) => {
  const { bot } = access(req, false, true);
  const updated = setBotStatus(bot, String(req.body?.status || ''), req.user, clientIp(req));
  res.json({ bot: serializeBot(updated, { accessLevel: 'editor', canManage: true }) });
});

router.patch('/:id/config', (req, res) => {
  requireJson(req);
  const { bot } = access(req, true);
  const payload = req.body?.config && typeof req.body.config === 'object'
    ? { ...req.body.config, newAiKey: req.body.newAiKey, clearOwnKey: req.body.clearOwnKey }
    : (req.body || {});
  saveDraftConfig(bot, payload, req.user, clientIp(req));
  const updated = getBotRow(bot.id);
  res.json({ bot: serializeBot(updated, { accessLevel: 'editor', canManage: req.user.role !== 'agent' }) });
});

router.post('/:id/publish', (req, res) => {
  const { bot } = access(req, true);
  const result = publishBot(bot, req.user, String(req.body?.note || ''), clientIp(req));
  res.json({ bot: serializeBot(result.bot, { accessLevel: 'editor', canManage: req.user.role !== 'agent' }), version: result.version, publishedAt: result.publishedAt });
});

router.get('/:id/versions', (req, res) => {
  const { bot } = access(req);
  res.json({ versions: listVersions(bot.id) });
});

router.get('/:id/versions/:versionId', (req, res) => {
  const { bot } = access(req);
  res.json({ version: getVersion(bot.id, Number(req.params.versionId)) });
});

router.post('/:id/versions/:versionId/restore', (req, res) => {
  const { bot } = access(req, true);
  const cfg = restoreVersion(bot, Number(req.params.versionId), req.user, clientIp(req));
  res.json({ bot: serializeBot(getBotRow(bot.id), { accessLevel: 'editor', canManage: req.user.role !== 'agent' }), restoredConfig: cfg });
});

router.post('/:id/duplicate', requireRole('owner', 'admin'), (req, res) => {
  const { bot } = access(req, false, true);
  const copy = duplicateBot(bot, req.user, clientIp(req));
  res.status(201).json({ bot: serializeBot(copy, { accessLevel: 'editor', canManage: true }) });
});

router.post('/:id/archive', (req, res) => {
  const { bot } = access(req, false, true);
  const updated = setBotStatus(bot, 'archived', req.user, clientIp(req));
  res.json({ bot: serializeBot(updated, { accessLevel: 'editor', canManage: true }) });
});

router.post('/:id/restore', (req, res) => {
  const { bot } = access(req, false, true);
  const status = bot.published_version ? 'disabled' : 'draft';
  const updated = setBotStatus(bot, status, req.user, clientIp(req));
  res.json({ bot: serializeBot(updated, { accessLevel: 'editor', canManage: true }) });
});

router.delete('/:id', requireRole('owner', 'admin'), (req, res) => {
  const { bot } = access(req, false, true);
  deleteArchivedBot(bot, req.user, clientIp(req));
  res.json({ ok: true });
});

router.post('/:id/domains', (req, res) => {
  const { bot } = access(req, true);
  const origin = addDomain(bot, req.body?.origin, req.user, clientIp(req));
  res.status(201).json({ domains: installationInfo(req, bot).domains, origin });
});

router.delete('/:id/domains', (req, res) => {
  const { bot } = access(req, true);
  const removed = removeDomain(bot, String(req.body?.origin || ''), req.user, clientIp(req));
  if (!removed) throw new ApiError(404, 'DOMAIN_NOT_FOUND', 'Domain không tồn tại trong danh sách.');
  res.json({ domains: installationInfo(req, bot).domains });
});

router.get('/:id/installation', (req, res) => {
  const { bot } = access(req);
  res.json({ installation: installationInfo(req, bot) });
});

router.post('/:id/installation/check', (req, res) => {
  const { bot } = access(req, true);
  const info = installationInfo(req, bot);
  const checkedAt = nowIso();
  const update = db.prepare('UPDATE bot_domains SET last_checked_at = ? WHERE bot_id = ? AND origin = ?');
  for (const domain of info.domains) update.run(checkedAt, bot.id, domain.origin);
  const checks = {
    botExists: true, widgetIdValid: /^w_[A-Za-z0-9_-]{8,}$/.test(bot.widget_id),
    scriptFilePresent: fsSync.existsSync(path.join(config.publicDir, 'widget.js')),
    published: Boolean(bot.published_version), enabled: bot.status === 'active',
    domainCount: info.domains.length, checkedAt,
    domains: info.domains.map(d => ({ origin: d.origin, allowed: true, lastConnectedAt: d.lastConnectedAt, connected: Boolean(d.lastConnectedAt) }))
  };
  audit({ userId: req.user.id, botId: bot.id, action: 'installation.check', entityType: 'bot', entityId: bot.id, details: { domainCount: info.domains.length } });
  res.json({ checks, installation: installationInfo(req, bot) });
});

router.post('/:id/test-ai', ah(async (req, res) => {
  const { bot } = access(req, true);
  const cfg = getDraftConfig(bot.id);
  const started = Date.now();
  try {
    const provider = resolveProviderForConfig(bot.id, cfg);
    const result = await callProvider(provider, {
      model: cfg.ai.model,
      messages: [{ role: 'user', content: 'ping' }],
      temperature: 0,
      maxTokens: 8,
      timeoutMs: Math.min(15_000, cfg.ai.timeoutMs),
      onToken: undefined
    });
    res.json({ ok: true, latencyMs: Date.now() - started, model: cfg.ai.model, providerName: provider.name, message: 'Kết nối thành công.', replyPreview: sanitizeErrorMessage(result.content, 80) });
  } catch (error) {
    res.json({
      ok: false, latencyMs: Date.now() - started, model: cfg?.ai?.model || '',
      error: { code: error?.code || 'AI_ERROR', message: sanitizeErrorMessage(error?.message || 'Không kết nối được nhà cung cấp AI.', 400) }
    });
  }
}));

router.post('/:id/assets/process', express.raw({ type: 'application/octet-stream', limit: '3mb' }), ah(async (req, res) => {
  const { bot } = access(req, true);
  const kind = ['contact-launcher', 'contact-channel', 'logo', 'avatar', 'launcher'].includes(String(req.query.kind)) ? String(req.query.kind) : 'contact-channel';
  const mime = String(req.headers['x-file-type'] || '').toLowerCase().split(';')[0];
  try {
    const processed = await processLogoImage(req.body, mime);
    const assetId = newId();
    const fileName = `${assetId}.${processed.ext}`;
    const dir = path.join(config.dataDir, 'uploads', bot.id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, fileName), processed.buffer, { mode: 0o600 });
    db.prepare('INSERT INTO bot_assets(id, bot_id, kind, mime, file_name, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(assetId, bot.id, kind, processed.mime, fileName, JSON.stringify(processed.analysis), nowIso());
    audit({ userId: req.user.id, botId: bot.id, action: 'asset.process', entityType: 'bot_asset', entityId: assetId, details: { kind, sourceMime: mime, width: processed.width, height: processed.height } });
    res.status(201).json({ assetId, url: `/api/public/assets/${bot.widget_id}/${assetId}`, mime: processed.mime, width: processed.width, height: processed.height, analysis: processed.analysis, kind });
  } catch (error) {
    throw new ApiError(400, 'INVALID_IMAGE', sanitizeErrorMessage(error?.message || 'Không xử lý được ảnh.', 300));
  }
}));

// Metadata cho ảnh đã upload từ bản cũ (chưa có meta_json): phân tích lại từ file nguồn,
// không sửa ảnh, không xóa nền và không tiết lộ đường dẫn lưu trữ.
router.get('/:id/assets/:assetId/meta', ah(async (req, res) => {
  const { bot } = access(req);
  const asset = db.prepare('SELECT * FROM bot_assets WHERE id = ? AND bot_id = ?').get(req.params.assetId, bot.id);
  if (!asset) throw new ApiError(404, 'ASSET_NOT_FOUND', 'Không tìm thấy ảnh của chatbot này.');
  let meta = parseJson(asset.meta_json, {});
  if (!meta || typeof meta.hasTransparency !== 'boolean') {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(asset.mime)) throw new ApiError(400, 'INVALID_IMAGE', 'Không thể phân tích định dạng ảnh này.');
    const data = await fs.readFile(path.join(config.dataDir, 'uploads', bot.id, asset.file_name));
    meta = (await processLogoImage(data, asset.mime)).analysis;
    db.prepare('UPDATE bot_assets SET meta_json = ? WHERE id = ? AND bot_id = ?').run(JSON.stringify(meta), asset.id, bot.id);
  }
  res.json({ assetId: asset.id, meta });
}));

const imageTypes = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif'
};
const imageSignatures = {
  'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff],
  'image/gif': [0x47, 0x49, 0x46, 0x38], 'image/webp': [0x52, 0x49, 0x46, 0x46]
};
function validImage(body, mime) {
  const signature = imageSignatures[mime];
  const webpOk = mime !== 'image/webp' || body?.subarray(8, 12).toString('ascii') === 'WEBP';
  return Buffer.isBuffer(body) && body.length > 0 && body.length <= 2 * 1024 * 1024 && signature && signature.every((byte, i) => body[i] === byte) && webpOk;
}

router.post('/:id/assets/:kind', express.raw({ type: 'application/octet-stream', limit: '2mb' }), ah(async (req, res) => {
  const { bot } = access(req, true);
  const kind = req.params.kind;
  if (!['logo', 'avatar', 'launcher'].includes(kind)) throw new ApiError(404, 'INVALID_ASSET_KIND', 'Loại ảnh không hợp lệ.');
  const mime = String(req.headers['x-file-type'] || '').toLowerCase();
  if (!imageTypes[mime] || !validImage(req.body, mime)) throw new ApiError(400, 'INVALID_IMAGE', 'Chỉ chấp nhận ảnh PNG, JPEG, WebP hoặc GIF hợp lệ, tối đa 2 MB.');
  const assetId = newId();
  const fileName = `${assetId}.${imageTypes[mime]}`;
  const dir = path.join(config.dataDir, 'uploads', bot.id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileName), req.body, { mode: 0o600 });
  db.prepare('INSERT INTO bot_assets(id, bot_id, kind, mime, file_name, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(assetId, bot.id, kind, mime, fileName, nowIso());
  audit({ userId: req.user.id, botId: bot.id, action: 'asset.upload', entityType: 'bot_asset', entityId: assetId, details: { kind, mime, size: req.body.length } });
  res.status(201).json({ assetId, kind, url: `/api/public/assets/${bot.widget_id}/${assetId}`, mime });
}));

router.delete('/:id/assets/:kind', (req, res) => {
  const { bot } = access(req, true);
  const kind = req.params.kind;
  if (!['logo', 'avatar', 'launcher'].includes(kind)) throw new ApiError(404, 'INVALID_ASSET_KIND', 'Loại ảnh không hợp lệ.');
  const cfg = getDraftConfig(bot.id);
  if (cfg?.appearance?.assets) cfg.appearance.assets[kind] = null;
  db.prepare('UPDATE bot_configs SET draft_json = ?, updated_at = ? WHERE bot_id = ?').run(JSON.stringify(cfg), nowIso(), bot.id);
  res.json({ bot: serializeBot(getBotRow(bot.id), { accessLevel: 'editor', canManage: req.user.role !== 'agent' }) });
});

router.get('/:id/audit', (req, res) => {
  const { bot } = access(req);
  res.json({ logs: auditLogs(bot.id) });
});

export default router;
