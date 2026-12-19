import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import { config } from './config.js';
import { db, nowIso, transaction, setSetting, getSetting, audit } from './db.js';
import { encryptSecret, newId } from './crypto.js';
import { defaultConfig, normalizeBotConfig } from './bot-config.js';
import { createBot, getBotRow, getDraftConfig, saveDraftConfig, publishBot, addDomain } from './bot-service.js';
import { createKnowledgeSource, enqueueIndexJob } from './knowledge.js';
import { sanitizeErrorMessage } from './security.js';
import { buildContactWidgetFromAppearance } from '../shared/contact-widget.js';

function decryptLegacy(packed, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(packed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(packed.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(packed.data, 'base64')), decipher.final()]).toString('utf8'));
}

async function readLegacySettings() {
  const candidates = [...new Set([path.join(config.dataDir, 'settings.enc'), path.resolve('data/settings.enc')])];
  let file = null;
  for (const candidate of candidates) {
    try { await fs.access(candidate); file = candidate; break; } catch {}
  }
  if (!file) return null;
  let packed;
  try { packed = JSON.parse(await fs.readFile(file, 'utf8')); } catch { throw new Error('Không đọc được tệp cấu hình mã hóa cũ.'); }
  const keys = [];
  if (config.legacyAdminToken.length >= 32) keys.push(['legacy-admin-token', crypto.scryptSync(config.legacyAdminToken, 'deepseek-chatbot-settings-v1', 32)]);
  keys.push(['encryption-key', crypto.scryptSync(config.encryptionKey, 'deepseek-chatbot-settings-v2', 32)]);
  if (config.encryptionKey && config.encryptionKey !== config.legacyAdminToken) keys.push(['legacy-same-key', crypto.scryptSync(config.encryptionKey, 'deepseek-chatbot-settings-v1', 32)]);
  for (const [name, key] of keys) {
    try { return { settings: decryptLegacy(packed, key), file, keyName: name }; } catch {}
  }
  throw new Error('Không giải mã được cấu hình cũ. Đặt LEGACY_ADMIN_TOKEN (ADMIN_TOKEN cũ) hoặc dùng đúng ENCRYPTION_KEY cũ.');
}

async function readLegacyIndex() {
  const candidates = [...new Set([path.join(config.dataDir, 'index.json'), path.resolve('data/index.json')])];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(await fs.readFile(candidate, 'utf8'));
      if (Array.isArray(parsed.chunks)) return { chunks: parsed.chunks, file: candidate };
    } catch {}
  }
  return { chunks: [], file: null };
}

async function readLegacyFirebase() {
  if (process.env.FIREBASE_ENABLED !== 'true') return null;
  try {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId) throw new Error('Thiếu FIREBASE_PROJECT_ID');
    let credentials;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
      const parsed = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
      credentials = { client_email: parsed.client_email, private_key: parsed.private_key };
    }
    const firestore = new Firestore({ projectId, credentials, ignoreUndefinedProperties: true });
    const botRef = firestore.collection('ragBots').doc(process.env.FIREBASE_BOT_ID || 'default');
    const meta = await botRef.get();
    const generation = meta.data()?.activeGeneration;
    const chunks = generation ? (await botRef.collection('chunks').where('generation', '==', generation).get()).docs.map(doc => {
      const { generation: _g, ...chunk } = doc.data(); return chunk;
    }) : [];
    const files = (await botRef.collection('knowledgeFiles').get()).docs.map(doc => ({ name: doc.data().name, text: doc.data().text }));
    return { chunks, files };
  } catch (error) {
    console.warn(JSON.stringify({ event: 'legacy_firebase_skipped', message: error.message }));
    return null;
  }
}

async function copyLegacyAsset(bot, sourceFile, mime, kind) {
  try {
    const data = await fs.readFile(sourceFile);
    if (!data.length) return null;
    const extMap = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = extMap[mime] || 'png';
    const assetId = newId();
    const fileName = `${assetId}.${ext}`;
    const dir = path.join(config.dataDir, 'uploads', bot.id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, fileName), data, { mode: 0o600 });
    db.prepare('INSERT INTO bot_assets(id, bot_id, kind, mime, file_name, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(assetId, bot.id, kind, mime || 'image/png', fileName, nowIso());
    return assetId;
  } catch { return null; }
}

async function copyLegacyAssetByNames(bot, fileNames, mime, kind) {
  for (const fileName of fileNames) {
    const assetId = await copyLegacyAsset(bot, fileName, mime, kind);
    if (assetId) return assetId;
  }
  return null;
}

async function insertLegacySource(bot, source) {
  if (!source.enabled) {
    const result = await createKnowledgeSource(bot, { type: 'text', name: source.name, config: { title: source.name, content: source.content || 'Nội dung chưa được lập chỉ mục.' }, isOfficial: true }, null, { enqueue: false });
    if (source.content) db.prepare('UPDATE knowledge_sources SET content_json = ?, status = ? WHERE id = ?').run(JSON.stringify([{ title: source.name, url: bot.website_url, text: source.content }]), 'disabled', result.source.id);
    return result.source.id;
  }
  if (source.type === 'text') {
    const result = await createKnowledgeSource(bot, { type: 'text', name: source.name, config: { title: source.name, content: source.content }, isOfficial: true }, null, { enqueue: false });
    return result.source.id;
  }
  if (source.type === 'file') {
    const id = newId(); const t = nowIso();
    db.prepare(`INSERT INTO knowledge_sources(id, bot_id, type, name, enabled, is_official, config_json, content_json, status, chunk_count, created_at, updated_at)
      VALUES (?, ?, 'file', ?, 1, 1, ?, ?, 'pending', 0, ?, ?)`)
      .run(id, bot.id, source.name, JSON.stringify({ fileName: source.fileName || source.name, mime: 'application/octet-stream', size: source.content.length, migrated: true }), JSON.stringify([{ title: source.name, url: '', text: source.content }]), t, t);
    return id;
  }
  const result = await createKnowledgeSource(bot, { type: source.type, name: source.name, config: source.config, isOfficial: true }, null, { enqueue: false });
  return result.source.id;
}

export async function runLegacyMigrationIfNeeded({ force = false } = {}) {
  const existingBots = db.prepare('SELECT COUNT(*) AS n FROM bots').get().n;
  if (existingBots > 0 && !force) return { migrated: false, reason: 'already_has_bots' };
  if (getSetting('legacy_migration')?.botId && !force) return { migrated: false, reason: 'already_migrated' };
  const legacy = await readLegacySettings();
  if (!legacy) return { migrated: false, reason: 'no_legacy_settings' };
  const s = legacy.settings;
  const localIndex = await readLegacyIndex();
  const firebase = await readLegacyFirebase();
  const oldChunks = localIndex.chunks.length ? localIndex.chunks : (firebase?.chunks || []);
  const knowledgeFiles = (s.knowledgeFiles?.length ? s.knowledgeFiles : (firebase?.files || []));
  const websiteUrl = s.websiteUrl || process.env.WEBSITE_URL || 'https://example.com';
  const providerId = newId();
  const t = nowIso();
  if (s.deepseekKey) {
    db.prepare(`INSERT INTO ai_providers(id, name, type, base_url, api_key_enc, key_last4, default_model, created_at, updated_at)
      VALUES (?, 'DeepSeek (di chuyển)', 'deepseek', 'https://api.deepseek.com/v1', ?, ?, ?, ?, ?)`)
      .run(providerId, encryptSecret(s.deepseekKey), s.deepseekKey.slice(-4), s.model || 'deepseek-chat', t, t);
  }
  const botRow = createBot({
    name: (s.botTitle || 'Trợ lý tư vấn').slice(0, 80),
    websiteUrl,
    aiProviderId: s.deepseekKey ? providerId : null,
    aiModel: s.deepseekKey ? (s.model || 'deepseek-chat') : ''
  }, null);
  const cfg = defaultConfig(s.botTitle || botRow.name);
  cfg.ai.providerId = s.deepseekKey ? providerId : null;
  cfg.ai.model = s.deepseekKey ? (s.model || 'deepseek-chat') : '';
  if (s.botInstructions) cfg.instructions.rules = `${cfg.instructions.rules}\n\nHƯỚNG DẪN RIÊNG TỪ PHIÊN BẢN CŨ:\n${s.botInstructions}`.slice(0, 5000);
  cfg.conversation.welcomeMessage = s.welcomeMessage || cfg.conversation.welcomeMessage;
  cfg.conversation.quickReplies = (Array.isArray(s.commands) ? s.commands : []).slice(0, 8).map(command => ({
    id: newId(), label: String(command.label || '').slice(0, 60), reply: '', url: /^https:\/\//i.test(command.url || '') ? command.url : ''
  })).filter(item => item.label && item.url);
  cfg.appearance.title = s.botTitle || botRow.name;
  cfg.appearance.primaryColor = /^#[0-9a-f]{6}$/i.test(s.botColor || '') ? s.botColor.toLowerCase() : cfg.appearance.primaryColor;
  cfg.appearance.subtitle = 'Hỗ trợ trực tuyến';
  cfg.appearance.contactChannels = [];
  const avatarAsset = s.iconVersion ? await copyLegacyAssetByNames(botRow, [path.join(config.dataDir, 'bot-icon.bin'), path.resolve('data/bot-icon.bin')], s.iconMime || 'image/png', 'avatar') : null;
  if (avatarAsset) cfg.appearance.assets.avatar = avatarAsset;
  if (s.contactIcons?.launcher?.version) {
    const launcherAsset = await copyLegacyAssetByNames(botRow, [path.join(config.dataDir, 'contact-icon-launcher.bin'), path.resolve('data/contact-icon-launcher.bin')], s.contactIcons.launcher.mime || 'image/png', 'launcher');
    if (launcherAsset) cfg.appearance.assets.launcher = launcherAsset;
  }
  for (const [type, label, legacyUrl] of [['zalo', 'Zalo', s.zaloUrl], ['messenger', 'Messenger', s.messengerUrl]]) {
    const enabled = s.contactVisibility?.[type] !== false;
    let iconUrl = '';
    if (s.contactIcons?.[type]?.version) {
      const assetId = await copyLegacyAssetByNames(botRow, [path.join(config.dataDir, `contact-icon-${type}.bin`), path.resolve(`data/contact-icon-${type}.bin`)], s.contactIcons[type].mime || 'image/png', `contact-${type}`);
      if (assetId) iconUrl = `/api/public/assets/${botRow.widget_id}/${assetId}`;
    }
    if (legacyUrl && /^https:\/\//i.test(legacyUrl)) {
      cfg.appearance.contactChannels.push({ id: newId(), type, label, href: legacyUrl, enabled, icon: type, iconUrl });
    }
  }
  for (const origin of s.origins || []) {
    try { if (new URL(origin).origin !== new URL(websiteUrl).origin) addDomain(botRow, origin, null); } catch {}
  }
  cfg.appearance.contactWidget = buildContactWidgetFromAppearance(cfg.appearance, { mode: 'multi_channel' });
  saveDraftConfig(botRow, cfg, null);

  const sourceIdsByKind = {};
  let sources = 0;
  const addSource = async (kind, source) => {
    try {
      const id = await insertLegacySource(botRow, source);
      sourceIdsByKind[kind] ||= [];
      sourceIdsByKind[kind].push({ id, ...source });
      sources++;
    } catch (error) { console.warn(JSON.stringify({ event: 'legacy_source_skipped', name: source.name, message: error.message })); }
  };
  if (s.crawlEnabled !== false) {
    await addSource('crawl', { name: `Website · ${new URL(websiteUrl).hostname}`, type: 'crawl', enabled: true, config: { startUrl: websiteUrl, maxPages: 25, maxDepth: 2, respectRobots: true } });
  }
  const extraUrls = Array.isArray(s.extraUrls) ? s.extraUrls.filter(value => { try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; } }).slice(0, 20) : [];
  if (extraUrls.length) await addSource('urls', { name: `URL cụ thể (${extraUrls.length})`, type: 'urls', enabled: true, config: { urls: extraUrls } });
  if (s.customText) await addSource('text', { name: 'Nội dung nhập tay (di chuyển)', type: 'text', enabled: true, content: String(s.customText).slice(0, 500_000) });
  for (const file of knowledgeFiles) await addSource('file', { name: file.name, fileName: file.name, type: 'file', enabled: true, content: file.text || '' });

  if (oldChunks.length) {
    const generationId = newId();
    const groups = new Map();
    const findSourceForChunk = chunk => {
      const list = sourceIdsByKind;
      if (String(chunk.id || '').startsWith('custom:file:')) return (list.file || []).find(src => src.fileName && String(chunk.id).includes(src.fileName));
      if (String(chunk.id || '').startsWith('custom:text')) return (list.text || [])[0];
      if ((list.urls || []).some(src => (src.config?.urls || []).includes(chunk.url))) return (list.urls || []).find(src => (src.config?.urls || []).includes(chunk.url));
      if (chunk.url && list.crawl?.length) return list.crawl[0];
      return (list.text || [])[0] || list.file?.[0] || null;
    };
    const chunkRows = [];
    oldChunks.forEach((chunk, index) => {
      const source = findSourceForChunk(chunk);
      if (source) {
        const key = `${chunk.url || ''}|${chunk.title || source.name}`;
        const existing = groups.get(source.id) || new Map();
        const doc = existing.get(key) || { title: chunk.title || source.name, url: chunk.url || '', pieces: [] };
        doc.pieces.push(chunk.text || '');
        existing.set(key, doc);
        groups.set(source.id, existing);
      }
      chunkRows.push({ sourceId: source?.id || null, title: chunk.title || 'Kiến thức di chuyển', url: chunk.url || '', content: chunk.text || '', official: 1 });
    });
    transaction(() => {
      db.prepare('INSERT INTO knowledge_generations(id, bot_id, chunk_count, note, created_at) VALUES (?, ?, ?, ?, ?)').run(generationId, botRow.id, chunkRows.length, 'legacy_import', nowIso());
      const insert = db.prepare(`INSERT INTO knowledge_chunks(bot_id, generation_id, source_id, chunk_index, title, url, content, official, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const counts = new Map();
      chunkRows.forEach((row, index) => {
        insert.run(botRow.id, generationId, row.sourceId, index, row.title, row.url, row.content, row.official, nowIso());
        if (row.sourceId) counts.set(row.sourceId, (counts.get(row.sourceId) || 0) + 1);
      });
      db.prepare('UPDATE bots SET active_kb_generation = ? WHERE id = ?').run(generationId, botRow.id);
      for (const [sourceId, existing] of groups) {
        const docs = [...existing.values()].map(doc => ({ title: doc.title, url: doc.url, text: doc.pieces.join('\n\n') }));
        db.prepare("UPDATE knowledge_sources SET content_json = ?, status = 'ready', chunk_count = ?, last_indexed_at = ?, updated_at = ? WHERE id = ? AND bot_id = ?")
          .run(JSON.stringify(docs), counts.get(sourceId) || 0, nowIso(), nowIso(), sourceId, botRow.id);
      }
    });
  }

  // Publish if there is a usable AI key; nếu thiếu key, vẫn giữ bản nháp để quản trị viên bổ sung.
  const fresh = getBotRow(botRow.id);
  let publishedVersion = 0;
  try {
    if (s.deepseekKey) {
      publishedVersion = publishBot(fresh, null, 'Di chuyển từ phiên bản đơn chatbot').version;
    } else {
      db.prepare("UPDATE bots SET status = 'draft' WHERE id = ?").run(botRow.id);
    }
  } catch (error) {
    console.warn(JSON.stringify({ event: 'legacy_publish_skipped', message: sanitizeErrorMessage(error.message) }));
  }
  if (!oldChunks.length && sources > 0) {
    const enabledSources = db.prepare('SELECT id FROM knowledge_sources WHERE bot_id = ? AND enabled = 1').all(botRow.id).map(r => r.id);
    if (enabledSources.length) enqueueIndexJob(botRow.id, { type: 'full', createdBy: null });
  }
  audit({ userId: null, botId: botRow.id, action: 'legacy.migration', entityType: 'bot', entityId: botRow.id, details: { legacyFile: legacy.file, keyName: legacy.keyName, oldChunks: oldChunks.length, sources, publishedVersion, firebaseUsed: Boolean(firebase) } });
  const result = { migrated: true, botId: botRow.id, sources, oldChunks: oldChunks.length, publishedVersion, knowledgeFiles: knowledgeFiles.length };
  setSetting('legacy_migration', { ...result, at: nowIso(), legacyFile: legacy.file, keyName: legacy.keyName });
  return result;
}
