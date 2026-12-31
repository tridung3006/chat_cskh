import { config } from './config.js';
import fsSync from 'node:fs';
import path from 'node:path';
import { db, nowIso, transaction, parseJson, audit } from './db.js';
import { newId, newWidgetId, decryptSecret, encryptSecret } from './crypto.js';
import { ApiError, normalizeOrigin, normalizeWebsiteUrl } from './security.js';
import { defaultConfig, normalizeBotConfig, withContactWidget } from './bot-config.js';
import { accessibleBots } from './auth.js';
import { knowledgeSummary, enqueueIndexJob, clearBotKnowledge } from './knowledge.js';
import { validateContactWidgetForPublish, contactWidgetNeedsAi } from '../shared/contact-widget.js';
import { validateLeadCaptureForPublish } from '../shared/lead-capture.js';
import { createConsentVersionSnapshot } from './lead-service.js';

export function getBotRow(botId) {
  return db.prepare('SELECT * FROM bots WHERE id = ?').get(botId);
}

export function getDraftConfig(botId) {
  const row = db.prepare('SELECT draft_json FROM bot_configs WHERE bot_id = ?').get(botId);
  return row ? withContactWidget(parseJson(row.draft_json, null)) : null;
}

export function getPublishedConfig(botRow, version = null) {
  const target = version || botRow.published_version;
  if (!target) return null;
  const row = db.prepare('SELECT config_json FROM bot_config_versions WHERE bot_id = ? AND version = ?').get(botRow.id, target);
  return row ? withContactWidget(parseJson(row.config_json, null)) : null;
}

export function assetUrls(widgetId, configValue) {
  const assets = configValue?.appearance?.assets || {};
  return Object.fromEntries(Object.entries(assets).map(([kind, id]) => [kind, id ? `/api/public/assets/${widgetId}/${id}` : '']));
}

export function providerName(providerId) {
  if (!providerId) return '';
  return db.prepare('SELECT name FROM ai_providers WHERE id = ?').get(providerId)?.name || '';
}

export function botListItems(user) {
  const rows = accessibleBots(user);
  const convStmt = db.prepare('SELECT COUNT(*) AS n FROM conversations WHERE bot_id = ? AND is_playground = 0');
  return rows.map(row => {
    const draft = getDraftConfig(row.id) || defaultConfig(row.name);
    const published = getPublishedConfig(row);
    const modelConfig = published?.ai || draft.ai;
    return {
      id: row.id,
      widgetId: row.widget_id,
      name: row.name,
      websiteUrl: row.website_url,
      status: row.status,
      model: modelConfig.model || '',
      providerId: modelConfig.providerId || null,
      providerName: providerName(modelConfig.providerId),
      conversationCount: convStmt.get(row.id).n,
      knowledge: knowledgeSummary(row),
      publishedVersion: row.published_version,
      publishedAt: row.published_at,
      updatedAt: row.updated_at,
      createdAt: row.created_at,
      archivedAt: row.archived_at,
      appearance: {
        title: draft.appearance.title,
        primaryColor: draft.appearance.primaryColor,
        avatarUrl: draft.appearance.assets?.avatar ? `/api/public/assets/${row.widget_id}/${draft.appearance.assets.avatar}` : ''
      }
    };
  });
}

export function serializeBot(row, access = { accessLevel: 'editor', canManage: true }) {
  const draft = getDraftConfig(row.id) || defaultConfig(row.name);
  const domains = db.prepare('SELECT origin, last_connected_at, last_checked_at, created_at FROM bot_domains WHERE bot_id = ? ORDER BY created_at').all(row.id)
    .map(item => ({ origin: item.origin, lastConnectedAt: item.last_connected_at, lastCheckedAt: item.last_checked_at, createdAt: item.created_at }));
  let draftKeyLast4 = null;
  if (draft.ai.keyId) draftKeyLast4 = db.prepare('SELECT last4 FROM bot_ai_keys WHERE id = ? AND bot_id = ?').get(draft.ai.keyId, row.id)?.last4 || null;
  const assetMeta = {};
  for (const asset of db.prepare("SELECT id, meta_json FROM bot_assets WHERE bot_id = ? AND meta_json <> '{}'").all(row.id)) {
    const meta = parseJson(asset.meta_json, null);
    if (meta && typeof meta === 'object' && Object.keys(meta).length) assetMeta[asset.id] = meta;
  }
  return {
    id: row.id,
    widgetId: row.widget_id,
    name: row.name,
    websiteUrl: row.website_url,
    status: row.status,
    publishedVersion: row.published_version,
    publishedAt: row.published_at,
    monthlyBudgetUsd: row.monthly_budget_usd,
    monthlyRequestLimit: row.monthly_request_limit,
    retentionDays: row.retention_days,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    draftConfig: draft,
    draftUpdatedAt: db.prepare('SELECT updated_at FROM bot_configs WHERE bot_id = ?').get(row.id)?.updated_at || row.updated_at,
    assetUrls: assetUrls(row.widget_id, draft),
    assetMeta,
    draftKeyLast4,
    domains,
    knowledge: knowledgeSummary(row),
    accessLevel: access.accessLevel,
    canManage: Boolean(access.canManage),
    canEdit: access.accessLevel === 'editor'
  };
}

export function createBot({ name, websiteUrl, aiProviderId = null, aiModel = '', instructions = null, appearance = null }, user, ip = null) {
  const cleanName = String(name || '').trim().slice(0, 80);
  if (cleanName.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên chatbot phải có ít nhất 2 ký tự.');
  const normalizedWebsite = normalizeWebsiteUrl(websiteUrl);
  const origin = new URL(normalizedWebsite).origin;
  const cfg = defaultConfig(cleanName);
  cfg.appearance.title = cleanName;
  if (aiProviderId) cfg.ai.providerId = String(aiProviderId);
  if (aiModel) cfg.ai.model = String(aiModel).trim().slice(0, 120);
  if (instructions && typeof instructions === 'object') {
    const merged = normalizeBotConfig({ instructions }, cfg, { botName: cleanName });
    cfg.instructions = merged.instructions;
  }
  if (appearance && typeof appearance === 'object') {
    cfg.appearance = normalizeBotConfig({ appearance }, cfg, { botName: cleanName }).appearance;
  }
  const id = newId();
  const t = nowIso();
  transaction(() => {
    db.prepare(`INSERT INTO bots(id, widget_id, name, website_url, status, retention_days, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`)
      .run(id, newWidgetId(), cleanName, normalizedWebsite, config.defaultRetentionDays, user?.id || null, t, t);
    db.prepare('INSERT INTO bot_configs(bot_id, draft_json, updated_by, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, JSON.stringify(cfg), user?.id || null, t);
    db.prepare('INSERT INTO bot_domains(bot_id, origin, added_by, created_at) VALUES (?, ?, ?, ?)').run(id, origin, user?.id || null, t);
  });
  audit({ userId: user?.id, botId: id, action: 'bot.create', entityType: 'bot', entityId: id, details: { name: cleanName, websiteUrl: normalizedWebsite }, ip });
  return getBotRow(id);
}

export function updateBotMeta(botRow, input, user, ip = null) {
  const updates = [];
  const values = [];
  const details = {};
  let newName = botRow.name;
  if (Object.hasOwn(input, 'name')) {
    const name = String(input.name || '').trim().slice(0, 80);
    if (name.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên chatbot phải có ít nhất 2 ký tự.');
    if (name !== botRow.name) { updates.push('name = ?'); values.push(name); details.name = name; newName = name; }
  }
  let newWebsite = botRow.website_url;
  if (Object.hasOwn(input, 'websiteUrl')) {
    const website = normalizeWebsiteUrl(input.websiteUrl);
    if (website !== botRow.website_url) { updates.push('website_url = ?'); values.push(website); details.websiteUrl = website; newWebsite = website; }
  }
  if (Object.hasOwn(input, 'monthlyBudgetUsd')) {
    const value = Number(input.monthlyBudgetUsd);
    if (!Number.isFinite(value) || value < 0 || value > 1_000_000) throw new ApiError(400, 'INVALID_LIMIT', 'Ngân sách phải là số từ 0 đến 1.000.000 USD.');
    updates.push('monthly_budget_usd = ?'); values.push(Math.round(value * 100) / 100); details.monthlyBudgetUsd = value;
  }
  if (Object.hasOwn(input, 'monthlyRequestLimit')) {
    const value = Number(input.monthlyRequestLimit);
    if (!Number.isInteger(value) || value < 0 || value > 100_000_000) throw new ApiError(400, 'INVALID_LIMIT', 'Giới hạn yêu cầu phải là số nguyên không âm.');
    updates.push('monthly_request_limit = ?'); values.push(value); details.monthlyRequestLimit = value;
  }
  if (Object.hasOwn(input, 'retentionDays')) {
    const value = Number(input.retentionDays);
    if (!Number.isInteger(value) || value < 1 || value > 3650) throw new ApiError(400, 'INVALID_LIMIT', 'Thời gian lưu phải từ 1 đến 3650 ngày.');
    updates.push('retention_days = ?'); values.push(value); details.retentionDays = value;
  }
  if (!updates.length) return botRow;
  updates.push('updated_at = ?'); values.push(nowIso(), botRow.id);
  transaction(() => {
    db.prepare(`UPDATE bots SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    if (newName !== botRow.name) {
      const draft = getDraftConfig(botRow.id);
      if (draft && draft.appearance.title === botRow.name) {
        draft.appearance.title = newName;
        db.prepare('UPDATE bot_configs SET draft_json = ?, updated_by = ?, updated_at = ? WHERE bot_id = ?').run(JSON.stringify(draft), user?.id || null, nowIso(), botRow.id);
      }
    }
  });
  audit({ userId: user?.id, botId: botRow.id, action: 'bot.update', entityType: 'bot', entityId: botRow.id, details, ip });
  return getBotRow(botRow.id);
}

export function setBotStatus(botRow, status, user, ip = null) {
  if (!['draft', 'active', 'disabled', 'archived'].includes(status)) throw new ApiError(400, 'INVALID_STATUS', 'Trạng thái chatbot không hợp lệ.');
  if (status === 'active' && !botRow.published_version) throw new ApiError(409, 'NOT_PUBLISHED', 'Hãy publish cấu hình trước khi bật chatbot.');
  if (botRow.status === 'archived' && status === 'active' && !botRow.published_version) throw new ApiError(409, 'NOT_PUBLISHED', 'Chatbot chưa có phiên bản publish.');
  const archivedAt = status === 'archived' ? nowIso() : null;
  db.prepare('UPDATE bots SET status = ?, archived_at = ?, updated_at = ? WHERE id = ?').run(status, archivedAt, nowIso(), botRow.id);
  audit({ userId: user?.id, botId: botRow.id, action: 'bot.status', entityType: 'bot', entityId: botRow.id, details: { from: botRow.status, to: status }, ip });
  return getBotRow(botRow.id);
}

export function saveDraftConfig(botRow, input, user, ip = null) {
  if (botRow.status === 'archived') throw new ApiError(409, 'ARCHIVED', 'Hãy khôi phục chatbot khỏi lưu trữ trước khi chỉnh sửa.');
  const current = getDraftConfig(botRow.id) || defaultConfig(botRow.name);
  const normalized = normalizeBotConfig(input, current, { botName: botRow.name });
  const nextAi = { ...normalized.ai };
  if (input && input.newAiKey) {
    const key = String(input.newAiKey).trim();
    if (key.length < 3 || key.length > 500) throw new ApiError(400, 'INVALID_API_KEY', 'API key không hợp lệ.');
    const keyId = newId();
    db.prepare('INSERT INTO bot_ai_keys(id, bot_id, encrypted_key, last4, created_at) VALUES (?, ?, ?, ?, ?)').run(keyId, botRow.id, encryptSecret(key), key.slice(-4), nowIso());
    nextAi.keyId = keyId;
  }
  if (input?.clearOwnKey) nextAi.keyId = null;
  if (nextAi.providerId && !db.prepare('SELECT 1 FROM ai_providers WHERE id = ?').get(nextAi.providerId)) throw new ApiError(400, 'PROVIDER_NOT_FOUND', 'Nhà cung cấp AI không tồn tại.');
  if (nextAi.keyId && !db.prepare('SELECT 1 FROM bot_ai_keys WHERE id = ? AND bot_id = ?').get(nextAi.keyId, botRow.id)) throw new ApiError(400, 'INVALID_API_KEY', 'API key riêng không hợp lệ.');
  normalized.ai = nextAi;
  const t = nowIso();
  db.prepare('UPDATE bot_configs SET draft_json = ?, updated_by = ?, updated_at = ? WHERE bot_id = ?').run(JSON.stringify(normalized), user?.id || null, t, botRow.id);
  db.prepare('UPDATE bots SET updated_at = ? WHERE id = ?').run(t, botRow.id);
  audit({ userId: user?.id, botId: botRow.id, action: 'config.save_draft', entityType: 'bot', entityId: botRow.id, details: { providerId: normalized.ai.providerId, model: normalized.ai.model, ownKey: Boolean(nextAi.keyId) }, ip });
  return normalized;
}

export function publishBot(botRow, user, note = '', ip = null) {
  if (botRow.status === 'archived') throw new ApiError(409, 'ARCHIVED', 'Không thể publish chatbot đang lưu trữ.');
  const cfg = getDraftConfig(botRow.id);
  if (!cfg) throw new ApiError(409, 'NO_DRAFT', 'Không có bản nháp để publish.');
  const contactWidget = cfg.appearance?.contactWidget || defaultConfig(botRow.name).appearance.contactWidget;
  const widgetErrors = validateContactWidgetForPublish(contactWidget);
  if (widgetErrors.length) throw new ApiError(400, 'INVALID_CONTACT_WIDGET', widgetErrors.join(' '));
  const leadErrors = validateLeadCaptureForPublish(cfg.leadCapture, { hasAi: contactWidgetNeedsAi(contactWidget) });
  if (leadErrors.length) throw new ApiError(400, 'INVALID_LEAD_CAPTURE', leadErrors.join(' '));
  const needsAi = contactWidgetNeedsAi(contactWidget);
  if (needsAi) {
    if (!cfg.ai.providerId || !cfg.ai.model) throw new ApiError(400, 'AI_NOT_CONFIGURED', 'Chọn nhà cung cấp AI và model trước khi publish.');
    const provider = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(cfg.ai.providerId);
    if (!provider) throw new ApiError(400, 'PROVIDER_NOT_FOUND', 'Nhà cung cấp AI không tồn tại.');
    let keyAvailable = Boolean(provider.api_key_enc);
    if (cfg.ai.keyId) keyAvailable = Boolean(db.prepare('SELECT 1 FROM bot_ai_keys WHERE id = ? AND bot_id = ?').get(cfg.ai.keyId, botRow.id));
    if (provider.type !== 'custom' && !keyAvailable) throw new ApiError(400, 'AI_NOT_CONFIGURED', 'Chưa có API key cho nhà cung cấp AI đã chọn.');
    if (!cfg.instructions.role || !cfg.instructions.scope) throw new ApiError(400, 'INSTRUCTIONS_REQUIRED', 'Cần nhập vai trò và phạm vi tư vấn trước khi publish.');
  }
  if (!cfg.appearance.title) throw new ApiError(400, 'INVALID_APPEARANCE', 'Tên hiển thị của chatbot không được để trống.');
  const nextVersion = botRow.published_version + 1;
  const t = nowIso();
  transaction(() => {
    db.prepare(`INSERT INTO bot_config_versions(bot_id, version, config_json, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(botRow.id, nextVersion, JSON.stringify(cfg), String(note || '').trim().slice(0, 300) || null, user?.id || null, t);
    if (cfg.leadCapture?.enabled) createConsentVersionSnapshot(botRow.id, nextVersion, cfg.leadCapture, user?.id || null, t);
    const nextStatus = botRow.status === 'disabled' ? 'disabled' : 'active';
    db.prepare('UPDATE bots SET published_version = ?, published_at = ?, status = ?, updated_at = ? WHERE id = ?').run(nextVersion, t, nextStatus, t, botRow.id);
  });
  audit({ userId: user?.id, botId: botRow.id, action: 'config.publish', entityType: 'bot', entityId: botRow.id, details: { version: nextVersion, note: String(note || '').slice(0, 300) }, ip });
  return { bot: getBotRow(botRow.id), version: nextVersion, publishedAt: t };
}

export function listVersions(botId) {
  return db.prepare(`SELECT v.id, v.version, v.note, v.created_at, u.name AS created_by_name, u.email AS created_by_email
    FROM bot_config_versions v LEFT JOIN users u ON u.id = v.created_by
    WHERE v.bot_id = ? ORDER BY v.version DESC`).all(botId).map(row => ({
    id: row.id, version: row.version, note: row.note || '', createdAt: row.created_at,
    createdByName: row.created_by_name || 'Hệ thống', createdByEmail: row.created_by_email || ''
  }));
}

export function getVersion(botId, versionId) {
  const row = db.prepare('SELECT * FROM bot_config_versions WHERE id = ? AND bot_id = ?').get(versionId, botId);
  if (!row) throw new ApiError(404, 'VERSION_NOT_FOUND', 'Không tìm thấy phiên bản cấu hình.');
  return { id: row.id, version: row.version, note: row.note || '', createdAt: row.created_at, config: withContactWidget(parseJson(row.config_json, null)) };
}

export function restoreVersion(botRow, versionId, user, ip = null) {
  if (botRow.status === 'archived') throw new ApiError(409, 'ARCHIVED', 'Hãy khôi phục chatbot khỏi lưu trữ trước.');
  const version = db.prepare('SELECT * FROM bot_config_versions WHERE id = ? AND bot_id = ?').get(versionId, botRow.id);
  if (!version) throw new ApiError(404, 'VERSION_NOT_FOUND', 'Không tìm thấy phiên bản cấu hình.');
  const cfg = withContactWidget(parseJson(version.config_json, null));
  db.prepare('UPDATE bot_configs SET draft_json = ?, updated_by = ?, updated_at = ? WHERE bot_id = ?').run(JSON.stringify(cfg), user?.id || null, nowIso(), botRow.id);
  db.prepare('UPDATE bots SET updated_at = ? WHERE id = ?').run(nowIso(), botRow.id);
  audit({ userId: user?.id, botId: botRow.id, action: 'config.restore_version', entityType: 'bot_config_version', entityId: String(versionId), details: { version: version.version }, ip });
  return cfg;
}

export function duplicateBot(botRow, user, ip = null) {
  const draft = getDraftConfig(botRow.id) || defaultConfig(botRow.name);
  const copyConfig = structuredClone(draft);
  copyConfig.appearance.title = `${draft.appearance.title} (bản sao)`.slice(0, 80);
  const oldKeyId = copyConfig.ai.keyId;
  copyConfig.ai.keyId = null;
  const id = newId();
  const t = nowIso();
  let newName = `${botRow.name} (bản sao)`.slice(0, 80);
  const assetMap = new Map();
  const copiedAssets = [];
  const uploadsDir = path.join(config.dataDir, 'uploads');
  for (const asset of db.prepare('SELECT * FROM bot_assets WHERE bot_id = ?').all(botRow.id)) {
    try {
      const ext = path.extname(asset.file_name) || '.bin';
      const newAssetId = newId();
      const newFileName = `${newAssetId}${ext}`;
      fsSync.mkdirSync(path.join(uploadsDir, id), { recursive: true });
      fsSync.copyFileSync(path.join(uploadsDir, botRow.id, asset.file_name), path.join(uploadsDir, id, newFileName));
      assetMap.set(asset.id, newAssetId);
      copiedAssets.push({ ...asset, newAssetId, newFileName });
    } catch (error) {
      console.warn(JSON.stringify({ event: 'asset_duplicate_skipped', assetId: asset.id, message: error.message }));
    }
  }
  const mapAssetId = oldId => oldId ? assetMap.get(oldId) || null : null;
  copyConfig.appearance.assets = Object.fromEntries(['logo', 'avatar', 'launcher'].map(kind => [kind, mapAssetId(copyConfig.appearance.assets?.[kind])]));
  const copiedWidget = copyConfig.appearance.contactWidget;
  if (copiedWidget) {
    copiedWidget.launcher.iconAssetId = mapAssetId(copiedWidget.launcher.iconAssetId);
    copiedWidget.launcher.openAssetId = mapAssetId(copiedWidget.launcher.openAssetId);
    for (const channel of copiedWidget.channels || []) {
      if (channel.icon?.source === 'upload') {
        const mapped = mapAssetId(channel.icon.assetId);
        if (mapped) channel.icon.assetId = mapped;
        else channel.icon = { ...channel.icon, source: 'builtin', assetId: null, icon: channel.icon.icon || 'link' };
      }
    }
  }
  transaction(() => {
    db.prepare(`INSERT INTO bots(id, widget_id, name, website_url, status, monthly_budget_usd, monthly_request_limit, retention_days, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`)
      .run(id, newWidgetId(), newName, botRow.website_url, botRow.monthly_budget_usd, botRow.monthly_request_limit, botRow.retention_days, user?.id || null, t, t);
    if (oldKeyId) {
      const keyRow = db.prepare('SELECT encrypted_key, last4 FROM bot_ai_keys WHERE id = ? AND bot_id = ?').get(oldKeyId, botRow.id);
      if (keyRow) {
        const keyId = newId();
        db.prepare('INSERT INTO bot_ai_keys(id, bot_id, encrypted_key, last4, created_at) VALUES (?, ?, ?, ?, ?)').run(keyId, id, keyRow.encrypted_key, keyRow.last4, t);
        copyConfig.ai.keyId = keyId;
      }
    }
    db.prepare('INSERT INTO bot_configs(bot_id, draft_json, updated_by, updated_at) VALUES (?, ?, ?, ?)').run(id, JSON.stringify(copyConfig), user?.id || null, t);
    for (const asset of copiedAssets) {
      db.prepare('INSERT INTO bot_assets(id, bot_id, kind, mime, file_name, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(asset.newAssetId, id, asset.kind, asset.mime, asset.newFileName, asset.meta_json || '{}', t);
    }
    for (const domain of db.prepare('SELECT origin FROM bot_domains WHERE bot_id = ?').all(botRow.id)) {
      db.prepare('INSERT INTO bot_domains(bot_id, origin, added_by, created_at) VALUES (?, ?, ?, ?)').run(id, domain.origin, user?.id || null, t);
    }
    const sourceMap = new Map();
    for (const source of db.prepare('SELECT * FROM knowledge_sources WHERE bot_id = ?').all(botRow.id)) {
      const newSourceId = newId();
      sourceMap.set(source.id, newSourceId);
      db.prepare(`INSERT INTO knowledge_sources(id, bot_id, type, name, enabled, is_official, config_json, content_json, status, last_error, last_warning, last_indexed_at, chunk_count, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
        .run(newSourceId, id, source.type, source.name, source.enabled, source.is_official, source.config_json, source.content_json,
          source.enabled ? (source.content_json ? 'ready' : 'pending') : 'disabled', source.last_warning, source.last_indexed_at, source.chunk_count, user?.id || null, t, t);
    }
    if (botRow.active_kb_generation) {
      const generationId = newId();
      const chunks = db.prepare('SELECT * FROM knowledge_chunks WHERE bot_id = ? AND generation_id = ? ORDER BY id').all(botRow.id, botRow.active_kb_generation);
      if (chunks.length) {
        db.prepare('INSERT INTO knowledge_generations(id, bot_id, chunk_count, note, created_at) VALUES (?, ?, ?, ?, ?)').run(generationId, id, chunks.length, 'duplicate', t);
        const insert = db.prepare(`INSERT INTO knowledge_chunks(bot_id, generation_id, source_id, chunk_index, title, url, content, official, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const chunk of chunks) insert.run(id, generationId, chunk.source_id ? sourceMap.get(chunk.source_id) || null : null, chunk.chunk_index, chunk.title, chunk.url, chunk.content, chunk.official, t);
        db.prepare('UPDATE bots SET active_kb_generation = ? WHERE id = ?').run(generationId, id);
      }
    }
  });
  audit({ userId: user?.id, botId: id, action: 'bot.duplicate', entityType: 'bot', entityId: id, details: { sourceBotId: botRow.id, name: newName }, ip });
  return getBotRow(id);
}

export function addDomain(botRow, rawOrigin, user, ip = null) {
  const origin = normalizeOrigin(rawOrigin);
  const existing = db.prepare('SELECT 1 FROM bot_domains WHERE bot_id = ? AND origin = ?').get(botRow.id, origin);
  if (!existing) {
    db.prepare('INSERT INTO bot_domains(bot_id, origin, added_by, created_at) VALUES (?, ?, ?, ?)').run(botRow.id, origin, user?.id || null, nowIso());
    audit({ userId: user?.id, botId: botRow.id, action: 'domain.add', entityType: 'bot_domain', entityId: origin, details: { origin }, ip });
  }
  return origin;
}

export function removeDomain(botRow, origin, user, ip = null) {
  const result = db.prepare('DELETE FROM bot_domains WHERE bot_id = ? AND origin = ?').run(botRow.id, origin);
  if (result.changes) audit({ userId: user?.id, botId: botRow.id, action: 'domain.remove', entityType: 'bot_domain', entityId: origin, details: { origin }, ip });
  return Boolean(result.changes);
}

export function installationInfo(req, botRow) {
  const base = (config.publicBaseUrl || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const embedCode = `<script\n  src="${base}/widget.js"\n  data-bot-id="${botRow.widget_id}"\n  defer>\n</script>`;
  const domains = db.prepare('SELECT origin, last_connected_at, last_checked_at, created_at FROM bot_domains WHERE bot_id = ? ORDER BY created_at').all(botRow.id);
  return {
    embedCode,
    widgetId: botRow.widget_id,
    scriptUrl: `${base}/widget.js`,
    domains: domains.map(d => ({
      origin: d.origin,
      createdAt: d.created_at,
      lastConnectedAt: d.last_connected_at,
      lastCheckedAt: d.last_checked_at,
      installed: Boolean(d.last_connected_at),
      status: d.last_connected_at ? 'connected' : 'waiting'
    })),
    published: Boolean(botRow.published_version),
    enabled: botRow.status === 'active'
  };
}

export function auditLogs(botId, limit = 30) {
  return db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.details_json, a.created_at, u.name AS user_name
    FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE a.bot_id = ? ORDER BY a.id DESC LIMIT ?`).all(botId, limit)
    .map(row => ({ id: row.id, action: row.action, entityType: row.entity_type, entityId: row.entity_id, details: parseJson(row.details_json, null), createdAt: row.created_at, userName: row.user_name || 'Hệ thống' }));
}

export function deleteArchivedBot(botRow, user, ip = null) {
  if (botRow.status !== 'archived') throw new ApiError(409, 'NOT_ARCHIVED', 'Hãy lưu trữ chatbot trước khi xóa vĩnh viễn.');
  clearBotKnowledge(botRow.id);
  db.prepare('DELETE FROM bots WHERE id = ?').run(botRow.id);
  audit({ userId: user?.id, botId: null, action: 'bot.delete', entityType: 'bot', entityId: botRow.id, details: { name: botRow.name, widgetId: botRow.widget_id }, ip });
}
