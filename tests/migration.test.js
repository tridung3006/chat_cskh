import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() { const s = http.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

async function startApp(env, port) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, ...env, PORT: String(port), PUBLIC_BASE_URL: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', d => { output += d.toString(); }); child.stderr.on('data', d => { output += d.toString(); });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early: ${output}`);
    try { const r = await fetch(base + '/api/health'); if (r.ok) return { child, base, output: () => output }; } catch {}
    await sleep(100);
  }
  child.kill(); throw new Error('Server timeout: ' + output);
}
async function stopApp(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await Promise.race([exited, sleep(3000)]); if (child.exitCode === null) child.kill('SIGKILL');
}

function legacyEncrypt(value, adminToken) {
  const key = crypto.scryptSync(adminToken, 'deepseek-chatbot-settings-v1', 32); const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

test('migration phiên bản cũ sang chatbot đầu tiên giữ prompt, key, kiến thức, URL, giao diện và icon', { timeout: 90000 }, async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-migrate-'));
  const sitePort = await freePort();
  const site = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<html><body><main>LEGACY LIVE SITE</main></body></html>'); });
  await new Promise(resolve => site.listen(sitePort, '127.0.0.1', resolve));
  const websiteUrl = `http://127.0.0.1:${sitePort}/`; const extraUrl = `http://127.0.0.1:${sitePort}/policy`;
  const legacyAdminToken = 'legacy-admin-token-at-least-32-characters-long-0123456789';
  const newEncryptionKey = 'new-encryption-key-at-least-32-characters-long-abcdef0123456789';
  const legacyMarker = 'LEGACY-PROMPT-MARKER: Luôn xưng em và gọi khách là anh/chị. Không tư vấn ngoài phạm vi.';
  const legacy = {
    deepseekKey: 'sk-legacy-key-for-migration-123456', model: 'deepseek-chat', websiteUrl, crawlEnabled: true,
    origins: [websiteUrl], botTitle: 'BOO Assistant Legacy', botColor: '#123456', extraUrls: [extraUrl],
    customText: 'LEGACY-TEXT-999 Bảo hành 12 tháng theo quy định cũ.', botInstructions: legacyMarker,
    welcomeMessage: 'Chào bạn từ phiên bản cũ', commands: [{ label: 'Nhắn Zalo', url: 'https://zalo.me/legacy' }],
    zaloUrl: 'https://zalo.me/legacy', messengerUrl: 'https://m.me/legacy', contactVisibility: { zalo: true, messenger: false, assistant: true },
    knowledgeFiles: [{ name: 'faq.txt', text: 'LEGACY-FILE-555 Đổi trả trong 7 ngày nếu còn hóa đơn.' }],
    iconVersion: 1, iconMime: 'image/png', contactIcons: { zalo: { version: 1, mime: 'image/png' }, launcher: { version: 1, mime: 'image/png' } }
  };
  await fs.writeFile(path.join(dataDir, 'settings.enc'), JSON.stringify(legacyEncrypt(legacy, legacyAdminToken)));
  await fs.writeFile(path.join(dataDir, 'bot-icon.bin'), Buffer.from([0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4]));
  await fs.writeFile(path.join(dataDir, 'contact-icon-zalo.bin'), Buffer.from([0x89, 0x50, 0x4E, 0x47, 5, 6, 7, 8]));
  await fs.writeFile(path.join(dataDir, 'contact-icon-launcher.bin'), Buffer.from([0x89, 0x50, 0x4E, 0x47, 9, 10, 11, 12]));
  const oldChunks = [
    { id: `${websiteUrl}#0`, url: websiteUrl, title: 'Trang chủ Legacy', text: 'LEGACY-CRAWL-777 Thông tin website cũ được giữ nguyên.' },
    { id: `extra:${extraUrl}#0`, url: extraUrl, title: 'Chính sách vận chuyển cũ', text: 'LEGACY-EXTRA-888 Giao hàng toàn quốc trong 2 ngày.' },
    { id: 'custom:text#0', url: websiteUrl, title: 'Kiến thức do quản trị viên cung cấp', text: 'LEGACY-TEXT-999 Bảo hành 12 tháng theo quy định cũ.' },
    { id: 'custom:file:faq.txt#0', url: websiteUrl, title: 'Tệp kiến thức: faq.txt', text: 'LEGACY-FILE-555 Đổi trả trong 7 ngày nếu còn hóa đơn.' }
  ];
  await fs.writeFile(path.join(dataDir, 'index.json'), JSON.stringify({ chunks: oldChunks }));
  const port = await freePort();
  const env = {
    NODE_ENV: 'test', DATA_DIR: dataDir, ENCRYPTION_KEY: newEncryptionKey, LEGACY_ADMIN_TOKEN: legacyAdminToken,
    ALLOW_LOCAL_URLS: 'true', AUTO_MIGRATE_LEGACY: 'true', ADMIN_EMAIL: 'owner@test.local', ADMIN_PASSWORD: 'OwnerPass!2345',
    COOKIE_SECURE: 'false', LOGIN_LIMIT_EMAIL: '1000', LOGIN_LIMIT_IP: '5000'
  };
  let app = await startApp(env, port); let cookie = '';
  const request = async (method, route, body) => {
    const response = await fetch(app.base + route, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = response.headers.getSetCookie?.() || []; if (set.length) cookie = set.map(v => v.split(';')[0]).join('; ');
    return { status: response.status, data: await response.json().catch(() => null), text: '' };
  };
  try {
    const login = await request('POST', '/api/auth/login', { email: 'owner@test.local', password: 'OwnerPass!2345' }); assert.equal(login.status, 200);
    const list = await request('GET', '/api/bots'); assert.equal(list.status, 200); assert.equal(list.data.bots.length, 1);
    const bot = list.data.bots[0]; assert.equal(bot.name, 'BOO Assistant Legacy'); assert.equal(bot.status, 'active'); assert.equal(bot.model, 'deepseek-chat'); assert.equal(bot.publishedVersion, 1);
    const detail = (await request('GET', `/api/bots/${bot.id}`)).data.bot;
    assert.ok(detail.draftConfig.instructions.rules.includes(legacyMarker));
    assert.equal(detail.draftConfig.appearance.primaryColor, '#123456'); assert.equal(detail.draftConfig.conversation.welcomeMessage, 'Chào bạn từ phiên bản cũ');
    assert.equal(detail.draftConfig.conversation.quickReplies[0].label, 'Nhắn Zalo'); assert.equal(detail.draftConfig.conversation.quickReplies[0].url, 'https://zalo.me/legacy');
    const zalo = detail.draftConfig.appearance.contactChannels.find(c => c.type === 'zalo'); const messenger = detail.draftConfig.appearance.contactChannels.find(c => c.type === 'messenger');
    assert.ok(zalo && zalo.enabled && zalo.href === 'https://zalo.me/legacy'); assert.ok(messenger && !messenger.enabled);
    assert.ok(detail.assetUrls.avatar.startsWith('/api/public/assets/'));
    assert.ok(zalo.iconUrl && zalo.iconUrl.includes('/api/public/assets/'));
    assert.ok(detail.assetUrls.launcher.startsWith('/api/public/assets/'));
    const migratedWidget = detail.draftConfig.appearance.contactWidget;
    assert.equal(migratedWidget.mode, 'multi_channel');
    assert.equal(migratedWidget.launcher.iconAssetId, detail.draftConfig.appearance.assets.launcher);
    assert.ok(migratedWidget.channels.some(channel => channel.action.type === 'ai_chat'));
    assert.equal(migratedWidget.channels.find(channel => channel.action.type === 'zalo').action.url, 'https://zalo.me/legacy');
    assert.equal(migratedWidget.channels.find(channel => channel.action.type === 'messenger').enabled, false);
    assert.equal(detail.knowledge.chunkCount, 4); assert.ok(detail.knowledge.sourceCount >= 4);
    assert.ok(!JSON.stringify(detail).includes('sk-legacy-key-for-migration-123456'));
    const providers = (await request('GET', '/api/providers')).data.providers; assert.equal(providers.length, 1); assert.equal(providers[0].type, 'deepseek'); assert.equal(providers[0].hasKey, true); assert.ok(!JSON.stringify(providers).includes('sk-legacy-key-for-migration-123456'));
    for (const marker of ['LEGACY-CRAWL-777', 'LEGACY-EXTRA-888', 'LEGACY-TEXT-999', 'LEGACY-FILE-555']) {
      const result = (await request('GET', `/api/bots/${bot.id}/knowledge/search?q=${encodeURIComponent(marker)}`)).data;
      assert.ok(result.results.some(r => r.snippet.includes(marker)), `missing legacy chunk ${marker}`);
    }
    const sourceList = (await request('GET', `/api/bots/${bot.id}/knowledge`)).data.sources;
    assert.ok(sourceList.some(s => s.type === 'crawl')); assert.ok(sourceList.some(s => s.type === 'urls')); assert.ok(sourceList.some(s => s.type === 'file')); assert.ok(sourceList.some(s => s.type === 'text'));
    const pub = await fetch(`${app.base}/api/public/widget/${bot.widgetId}/config`, { headers: { origin: new URL(websiteUrl).origin } });
    assert.equal(pub.status, 200); const cfg = await pub.json(); assert.equal(cfg.title, 'BOO Assistant Legacy'); assert.equal(cfg.welcomeMessage, 'Chào bạn từ phiên bản cũ');
    const pubText = JSON.stringify(cfg); assert.ok(!pubText.includes('sk-legacy-key')); assert.ok(!pubText.includes('LEGACY-PROMPT-MARKER')); assert.ok(cfg.contactChannels.some(c => c.label === 'Zalo')); assert.ok(!cfg.contactChannels.some(c => c.label === 'Messenger')); assert.equal(cfg.contactWidget.mode, 'multi_channel');
    // Chạy lại không nhân đôi dữ liệu; file cũ vẫn còn nguyên (migration không phá dữ liệu nguồn).
    await stopApp(app.child); app = await startApp(env, port); cookie = ''; await request('POST', '/api/auth/login', { email: 'owner@test.local', password: 'OwnerPass!2345' });
    assert.equal((await request('GET', '/api/bots')).data.bots.length, 1);
    await fs.access(path.join(dataDir, 'settings.enc')); await fs.access(path.join(dataDir, 'index.json'));
  } finally {
    await stopApp(app.child); await new Promise(resolve => site.close(resolve)); await fs.rm(dataDir, { recursive: true, force: true });
  }
});
