import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  DEFAULT_LAUNCHER, DEFAULT_CHANNEL_DEFAULTS, DEFAULT_ANIMATION, DEFAULT_MOBILE, templateToChannel, deepClone
} from '../shared/contact-widget.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ENCRYPTION_KEY = 'contact-test-key-64-characters-long-0123456789abcdef0123456789abcdef';

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async request(method, route, { body, headers = {}, raw = false } = {}) {
    const response = await fetch(this.base + route, {
      method,
      headers: { ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
    });
    const setCookies = response.headers.getSetCookie?.() || [];
    if (setCookies.length) this.cookie = setCookies.map(value => value.split(';')[0]).join('; ');
    const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
  get(route) { return this.request('GET', route); }
  post(route, body) { return this.request('POST', route, { body: body ?? {} }); }
  patch(route, body) { return this.request('PATCH', route, { body }); }
}
async function startServer(env, port) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, ...env, PORT: String(port), PUBLIC_BASE_URL: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', chunk => { output += chunk.toString(); }); child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    try { const response = await fetch(base + '/api/health'); if (response.ok) return { child, base, output: () => output }; } catch {}
    await sleep(100);
  }
  child.kill(); throw new Error(`Server did not become healthy: ${output}`);
}
async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM');
  await Promise.race([exited, sleep(3000)]); if (child.exitCode === null) child.kill('SIGKILL');
}
async function publicRequest(base, widgetId, route, { method = 'POST', origin, body, headers = {}, raw = false } = {}) {
  const response = await fetch(`${base}/api/public/widget/${widgetId}${route}`, {
    method, headers: { ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...(origin ? { origin } : {}), ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
  });
  const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, text, headers: response.headers };
}

function makeChannels(aiChannel) {
  const ai = deepClone(aiChannel);
  ai.id = 'ai-qa'; ai.name = 'Trợ lý AI'; ai.label = 'Trợ lý AI QA'; ai.enabled = true; ai.visibility = { desktop: true, mobile: true };
  const zalo = templateToChannel('zalo', {});
  zalo.id = 'zalo-qa'; zalo.name = 'Zalo OA'; zalo.label = 'Zalo OA'; zalo.action = { type: 'zalo', url: 'https://zalo.me/0901234567', openInNewTab: true };
  const x = templateToChannel('custom', {});
  x.id = 'custom-x-qa'; x.name = 'X chính thức'; x.label = 'Liên hệ qua X';
  x.action = { type: 'external_url', url: 'https://example.com/contact-x', openInNewTab: true };
  x.style = { backgroundColor: '#000000', hoverBackgroundColor: '#27272a', textColor: '#ffffff' };
  x.icon = { source: 'builtin', icon: 'x', assetId: null, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background' };
  x.visibility = { desktop: true, mobile: true };
  return [ai, zalo, x];
}

test('Contact Widget API: publish modes, processed logo uploads, custom channels, analytics, isolation and duplicate', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-contact-'));
  const port = await freePort(); const base = `http://127.0.0.1:${port}`; const origin = 'http://127.0.0.1:49321';
  const server = await startServer({
    NODE_ENV: 'test', DATA_DIR: dataDir, ENCRYPTION_KEY, ADMIN_EMAIL: 'owner@contact.test', ADMIN_PASSWORD: 'Contact-owner-2026!',
    COOKIE_SECURE: 'false', ALLOW_LOCAL_URLS: 'true', AUTO_MIGRATE_LEGACY: 'false', LOGIN_LIMIT_EMAIL: '1000', LOGIN_LIMIT_IP: '5000'
  }, port);
  t.after(async () => { await stopServer(server.child); await fs.rm(dataDir, { recursive: true, force: true }); });
  const owner = new Client(base);
  assert.equal((await owner.post('/api/auth/login', { email: 'owner@contact.test', password: 'Contact-owner-2026!' })).status, 200);
  const created = await owner.post('/api/bots', { name: 'Contact Shop', websiteUrl: origin });
  assert.equal(created.status, 201);
  let bot = created.data.bot;
  let processedPngAssetId = null;
  let opaquePngAssetId = null;
  assert.equal(bot.draftConfig.appearance.contactWidget.mode, 'multi_channel');
  assert.equal(bot.draftConfig.appearance.contactWidget.launcher.icon, 'phone');
  assert.equal(bot.draftConfig.appearance.contactWidget.channels[0].action.type, 'ai_chat');

  const initialChannels = makeChannels(bot.draftConfig.appearance.contactWidget.channels[0]);
  const contactOnlyWidget = {
    mode: 'contact_only', launcher: deepClone(DEFAULT_LAUNCHER), channelDefaults: deepClone(DEFAULT_CHANNEL_DEFAULTS),
    animation: deepClone(DEFAULT_ANIMATION), mobile: deepClone(DEFAULT_MOBILE), channels: initialChannels
  };
  let saved = await owner.patch(`/api/bots/${bot.id}/config`, { config: { appearance: { contactWidget: contactOnlyWidget } } });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.data.bot.draftConfig.appearance.contactWidget.mode, 'contact_only');
  assert.equal(saved.data.bot.draftConfig.appearance.contactWidget.channels.length, 3);
  let published = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'Contact Only, no AI configured' });
  assert.equal(published.status, 200, published.text);
  assert.equal(published.data.version, 1);
  assert.equal((await owner.get(`/api/bots/${bot.id}`)).data.bot.status, 'active');

  let configRes = await publicRequest(base, bot.widgetId, '/config', { method: 'GET', origin });
  assert.equal(configRes.status, 200);
  let pub = configRes.data;
  assert.equal(pub.contactWidget.mode, 'contact_only');
  assert.equal(pub.contactWidget.channels.find(channel => channel.id === 'custom-x-qa').style.hoverBackgroundColor, '#27272a');
  assert.equal(pub.contactWidget.channels.find(channel => channel.id === 'ai-qa').action.type, 'ai_chat');
  assert.ok(pub.contactChannels.some(channel => channel.label === 'Zalo OA'));
  let chatRes = await publicRequest(base, bot.widgetId, '/chat', { origin, body: { message: 'Hello contact-only bot', visitorId: 'v_contact_only_1', stream: false } });
  assert.equal(chatRes.status, 403);
  assert.equal(chatRes.data.code, 'CONTACT_ONLY_MODE');
  const playRes = await owner.post(`/api/bots/${bot.id}/playground/chat`, { message: 'Playground should not call LLM' });
  assert.equal(playRes.status, 409);
  assert.equal(playRes.data.code, 'CONTACT_ONLY_MODE');

  // Per-bot legacy contactChannels compatibility: old clients keep sending the old field.
  const botB = (await owner.post('/api/bots', { name: 'Legacy Contact Bot', websiteUrl: 'http://127.0.0.1:49322' })).data.bot;
  const legacySave = await owner.patch(`/api/bots/${botB.id}/config`, { config: { appearance: { contactChannels: [{ id: 'old-zalo-1', type: 'zalo', label: 'Zalo cũ', href: 'https://zalo.me/old', enabled: true, icon: 'zalo' }] } } });
  assert.equal(legacySave.status, 200);
  const legacyWidget = legacySave.data.bot.draftConfig.appearance.contactWidget;
  assert.ok(legacyWidget.channels.some(channel => channel.label === 'Zalo cũ' && channel.action.type === 'zalo'), 'legacy contactChannels become contactWidget channels');
  assert.ok(legacyWidget.channels.some(channel => channel.action.type === 'ai_chat'), 'AI channel remains available after legacy migration');
  assert.equal(legacyWidget.channels.find(channel => channel.label === 'Zalo cũ').id, 'old-zalo-1');

  await t.test('logo processing endpoint validates, sanitizes SVG, trims, optimizes and isolates by bot', async () => {
    const transparentPng = await sharp({ create: { width: 360, height: 240, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><ellipse cx="80" cy="50" rx="74" ry="42" fill="#1877f2"/></svg>'), left: 100, top: 70 }])
      .png().toBuffer();
    const pngUpload = await owner.request('POST', `/api/bots/${bot.id}/assets/process?kind=contact-channel`, {
      body: transparentPng, raw: true, headers: { 'content-type': 'application/octet-stream', 'x-file-type': 'image/png', 'x-file-name': 'zalo.png' }
    });
    assert.equal(pngUpload.status, 201, pngUpload.text);
    assert.equal(pngUpload.data.mime, 'image/png');
    assert.match(pngUpload.data.url, new RegExp(`^/api/public/assets/${bot.widgetId}/`));
    assert.equal(pngUpload.data.analysis.trimmed, true);
    assert.equal(pngUpload.data.analysis.hasTransparency, true);
    assert.equal(pngUpload.data.analysis.sourceHasTransparency, true);
    assert.ok(pngUpload.data.analysis.originalWidth === 360 && pngUpload.data.analysis.trimmedWidth < 360);
    assert.ok(pngUpload.data.width <= 256 && pngUpload.data.height <= 256);
    assert.match(pngUpload.data.analysis.suggestedBackgroundColor, /^#[0-9a-f]{6}$/);
    assert.ok(pngUpload.data.analysis.contrastText >= 4.5);
    processedPngAssetId = pngUpload.data.assetId;
    const assetFetch = await fetch(base + pngUpload.data.url, { headers: { origin } });
    assert.equal(assetFetch.status, 200);
    assert.match(assetFetch.headers.get('content-type') || '', /image\/png/);
    const bytes = Buffer.from(await assetFetch.arrayBuffer());
    assert.equal(bytes[0], 0x89);

    const opaqueWhitePng = await sharp({ create: { width: 240, height: 140, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 255 } } })
      .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><circle cx="120" cy="70" r="44" fill="#1666d6"/></svg>'), left: 0, top: 0 }])
      .png().toBuffer();
    const opaqueUpload = await owner.request('POST', `/api/bots/${bot.id}/assets/process?kind=contact-channel`, {
      body: opaqueWhitePng, raw: true, headers: { 'content-type': 'application/octet-stream', 'x-file-type': 'image/png', 'x-file-name': 'opaque.png' }
    });
    assert.equal(opaqueUpload.status, 201, opaqueUpload.text);
    assert.equal(opaqueUpload.data.analysis.hasTransparency, false, 'opaque PNG (even with alpha channel) triggers the Admin transparent-background warning');
    assert.equal(opaqueUpload.data.analysis.sourceHasTransparency, false);
    assert.equal(opaqueUpload.data.analysis.trimmed, false, 'opaque white canvas is not auto-trimmed or keyed out');
    assert.equal(opaqueUpload.data.analysis.originalWidth, 240);
    assert.equal(opaqueUpload.data.analysis.originalHeight, 140);
    opaquePngAssetId = opaqueUpload.data.assetId;

    const unsafeSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" onload="alert(1)">
      <script>window.pwned=1</script><foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
      <circle cx="150" cy="75" r="70" fill="url(https://evil.example/fill)"/>
      <circle cx="150" cy="75" r="45" fill="#0f766e" onclick="alert(2)"/>
    </svg>`);
    const svgUpload = await owner.request('POST', `/api/bots/${bot.id}/assets/process?kind=contact-channel`, {
      body: unsafeSvg, raw: true, headers: { 'content-type': 'application/octet-stream', 'x-file-type': 'image/svg+xml', 'x-file-name': 'unsafe.svg' }
    });
    assert.equal(svgUpload.status, 201, svgUpload.text);
    assert.equal(svgUpload.data.mime, 'image/png');
    assert.equal(svgUpload.data.analysis.trimmed, true);
    assert.ok(svgUpload.data.width > 50 && svgUpload.data.width <= 256);
    const svgAsset = await fetch(base + svgUpload.data.url);
    const svgBytes = Buffer.from(await svgAsset.arrayBuffer());
    assert.match(svgAsset.headers.get('content-type') || '', /image\/png/);
    assert.ok(!svgBytes.toString('utf8').includes('<script'), 'sanitized SVG is served only as raster PNG');
    assert.ok(!svgBytes.toString('utf8').includes('evil.example'));

    const wrongType = await owner.request('POST', `/api/bots/${bot.id}/assets/process?kind=contact-channel`, { body: Buffer.from('not an image'), raw: true, headers: { 'x-file-type': 'image/png' } });
    assert.equal(wrongType.status, 400);
    assert.equal(wrongType.data.code, 'INVALID_IMAGE');
    const wrongSignature = await owner.request('POST', `/api/bots/${bot.id}/assets/process?kind=contact-channel`, { body: Buffer.from('not a png but long enough for a signature check'), raw: true, headers: { 'x-file-type': 'image/png' } });
    assert.equal(wrongSignature.status, 400);
    // Assets belong to exactly one bot/widget. Knowing the asset ID is not enough.
    const crossBot = await fetch(`${base}/api/public/assets/${botB.widgetId}/${pngUpload.data.assetId}`);
    assert.equal(crossBot.status, 404);

    const detail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
    assert.equal(detail.assetMeta[pngUpload.data.assetId].hasTransparency, true, 'asset transparency metadata persists for Admin warnings after reload');
    assert.equal(detail.assetMeta[opaquePngAssetId].hasTransparency, false);
    assert.equal((await owner.get(`/api/bots/${bot.id}/assets/${pngUpload.data.assetId}/meta`)).data.meta.hasTransparency, true);
    assert.equal((await owner.get(`/api/bots/${botB.id}/assets/${pngUpload.data.assetId}/meta`)).status, 404, 'asset metadata is scoped to its own bot');
    assert.equal((await new Client(base).get(`/api/bots/${bot.id}/assets/${pngUpload.data.assetId}/meta`)).status, 401);
    const widget = deepClone(detail.draftConfig.appearance.contactWidget);
    widget.channels.find(channel => channel.id === 'custom-x-qa').icon = { source: 'upload', icon: 'x', assetId: pngUpload.data.assetId, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'monochrome' };
    widget.channels.find(channel => channel.id === 'custom-x-qa').style = { iconColor: '#facc15', labelPaddingX: 24 };
    const svgChannel = templateToChannel('custom', {});
    svgChannel.id = 'svg-channel-qa'; svgChannel.name = 'Kênh logo SVG'; svgChannel.label = 'Kênh SVG';
    svgChannel.action = { type: 'external_url', url: 'https://example.com/svg-channel', openInNewTab: true };
    svgChannel.icon = { source: 'upload', icon: 'link', assetId: svgUpload.data.assetId, url: '', fit: 'contain', size: null, padding: null, mode: 'full_image' };
    svgChannel.style = {};
    svgChannel.visibility = { desktop: true, mobile: true };
    widget.channels.push(svgChannel);
    const saved2 = await owner.patch(`/api/bots/${bot.id}/config`, { config: { appearance: { contactWidget: widget } } });
    assert.equal(saved2.status, 200, saved2.text);
    const pub2 = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'Custom channel with processed logos' });
    assert.equal(pub2.status, 200, pub2.text);
    const config2 = (await publicRequest(base, bot.widgetId, '/config', { method: 'GET', origin })).data;
    const custom = config2.contactWidget.channels.find(channel => channel.id === 'custom-x-qa');
    assert.ok(custom.icon.url.startsWith(`/api/public/assets/${bot.widgetId}/`));
    assert.equal(custom.icon.size, config2.contactWidget.channelDefaults.logoSize);
    assert.equal(custom.icon.colorMode, 'monochrome');
    assert.equal(custom.style.iconColor, '#facc15');
    assert.equal(custom.style.labelPaddingX, 24);
    assert.equal(config2.contactWidget.mobile.labelMode, 'icon_only');
    assert.equal(config2.contactWidget.channels.find(channel => channel.id === 'svg-channel-qa').icon.mode, 'full_image');
    assert.equal(config2.contactWidget.channels.find(channel => channel.id === 'svg-channel-qa').style.buttonSize, config2.contactWidget.channelDefaults.buttonSize);
    assert.equal((await fetch(base + custom.icon.url)).status, 200);
    t.diagnostic(`uploaded png asset ${pngUpload.data.assetId} and sanitized svg asset ${svgUpload.data.assetId}`);
  });

  await t.test('analytics separates impressions, list opens, channel clicks, AI opens and real conversations', async () => {
    const send = (payload) => publicRequest(base, bot.widgetId, '/events', { origin, body: { visitorId: 'visitor_contact_1', pageUrl: `${origin}/collections/all`, ...payload } });
    for (const payload of [
      { event: 'widget_impression', visitorId: 'visitor_contact_1', pageUrl: `${origin}/collections/all`, device: 'desktop' },
      { event: 'widget_impression', visitorId: 'visitor_contact_2', pageUrl: origin + '/', device: 'mobile' },
      { event: 'contact_menu_open', visitorId: 'visitor_contact_1', pageUrl: `${origin}/collections/all`, device: 'desktop' },
      { event: 'contact_click', visitorId: 'visitor_contact_1', pageUrl: `${origin}/collections/all`, channelId: 'custom-x-qa', channelName: 'X chính thức', label: 'Liên hệ qua X', actionType: 'external_url', device: 'desktop' },
      { event: 'contact_click', visitorId: 'visitor_contact_2', pageUrl: origin + '/', channelId: 'custom-x-qa', channelName: 'X chính thức', label: 'Liên hệ qua X', actionType: 'external_url', device: 'mobile' },
      { event: 'contact_click', visitorId: 'visitor_contact_1', pageUrl: `${origin}/collections/all`, channelId: 'zalo-qa', channelName: 'Zalo OA', label: 'Zalo OA', actionType: 'zalo', device: 'desktop' }
    ]) assert.equal((await send(payload)).status, 200);
    assert.equal((await send({ event: 'not_allowed_event' })).status, 400);
    const analytics = (await owner.get(`/api/analytics?botId=${bot.id}`)).data;
    const cw = analytics.contactWidget;
    assert.equal(cw.impressions, 2);
    assert.equal(cw.menuOpens, 1);
    assert.equal(cw.channelClicks, 3);
    assert.equal(cw.aiChatOpens, 0);
    assert.equal(cw.aiConversations, 0);
    assert.equal(cw.aiConversations, analytics.metrics.totalConversations, 'real conversation count is not inferred from clicks');
    assert.equal(analytics.metrics.contactClicks, 3);
    assert.equal(cw.channelClickRate, 300);
    const custom = cw.channels.find(channel => channel.channelId === 'custom-x-qa');
    const zalo = cw.channels.find(channel => channel.channelId === 'zalo-qa');
    const svgChannel = cw.channels.find(channel => channel.channelId === 'svg-channel-qa');
    assert.deepEqual({ clicks: custom.clicks, rate: custom.clickRate, share: custom.sharePercent, desktop: custom.desktopClicks, mobile: custom.mobileClicks }, { clicks: 2, rate: 200, share: 66.7, desktop: 1, mobile: 1 });
    assert.deepEqual({ clicks: zalo.clicks, rate: zalo.clickRate, share: zalo.sharePercent }, { clicks: 1, rate: 100, share: 33.3 });
    assert.deepEqual({ clicks: svgChannel.clicks, rate: svgChannel.clickRate, share: svgChannel.sharePercent }, { clicks: 0, rate: 0, share: 0 });
    assert.equal(cw.channels.some(channel => channel.actionType === 'ai_chat'), false, 'AI channel is not listed for Contact Only');
    const desktop = cw.devices.find(device => device.device === 'desktop'); const mobile = cw.devices.find(device => device.device === 'mobile');
    assert.equal(desktop.clicks, 2); assert.equal(mobile.clicks, 1);
    assert.equal(cw.hourly.reduce((sum, item) => sum + item.clicks, 0), 3);
    assert.equal(cw.daily.reduce((sum, item) => sum + item.clicks, 0), 3);
    assert.equal(cw.pages.length, 2);
    assert.equal(cw.pages.find(page => page.url.endsWith('/collections/all')).clicks, 2);
    assert.ok(analytics.definitions.contactWidget.includes('không phải')); assert.ok(analytics.definitions.aiOpens.includes('conversations'));
    t.diagnostic(`analytics: impressions=${cw.impressions} menuOpens=${cw.menuOpens} clicks=${cw.channelClicks} channels=${cw.channels.length}`);
  });

  await t.test('multi-channel needs AI only when an AI channel is enabled; reorder/unlimited channels and duplicate assets persist', async () => {
    const detail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
    const widget = deepClone(detail.draftConfig.appearance.contactWidget);
    // 20 external channels + AI channel. Reorder by moving the last custom channel to position 4 and persist.
    widget.mode = 'multi_channel';
    widget.channels = [widget.channels.find(channel => channel.id === 'ai-qa'), ...Array.from({ length: 20 }, (_, index) => {
      const channel = templateToChannel('custom', {});
      channel.id = `many-qa-${index}`; channel.name = `Kênh mở rộng ${index}`; channel.label = `Kênh mở rộng ${index}`;
      channel.action = { type: 'external_url', url: `https://example.com/contact-${index}`, openInNewTab: true };
      channel.style = {};
      return channel;
    })];
    let wrong = await owner.patch(`/api/bots/${bot.id}/config`, { config: { appearance: { contactWidget: widget } } });
    assert.equal(wrong.status, 200, wrong.text);
    assert.equal(wrong.data.bot.draftConfig.appearance.contactWidget.channels.length, 21, '20 channels are stored without a hard cap');
    const aiRequired = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'Should require AI provider' });
    assert.equal(aiRequired.status, 400);
    assert.equal(aiRequired.data.code, 'AI_NOT_CONFIGURED');
    const noAiChannel = deepClone(wrong.data.bot.draftConfig.appearance.contactWidget);
    noAiChannel.channels = noAiChannel.channels.filter(channel => channel.action.type !== 'ai_chat');
    noAiChannel.channels[10].style.buttonSize = 48; // channel override survives widget-level change
    noAiChannel.channelDefaults.buttonSize = 52;
    noAiChannel.channels = [noAiChannel.channels[19], ...noAiChannel.channels.slice(0, 19)];
    const savedNoAi = await owner.patch(`/api/bots/${bot.id}/config`, { config: { appearance: { contactWidget: noAiChannel } } });
    assert.equal(savedNoAi.status, 200, savedNoAi.text);
    const afterSave = savedNoAi.data.bot.draftConfig.appearance.contactWidget;
    assert.equal(afterSave.channels.length, 20);
    assert.equal(afterSave.channels[0].id, 'many-qa-19', 'array order is the persisted display order');
    assert.equal(afterSave.channels.find(channel => channel.id === 'many-qa-10').style.buttonSize, 48, 'channel override kept');
    assert.equal(afterSave.channels.find(channel => channel.id === 'many-qa-0').style.buttonSize, undefined, 'inheriting channel stores no copied default');
    const publishedNoAi = await owner.post(`/api/bots/${bot.id}/publish`, { note: '20 contact channels, no AI channel' });
    assert.equal(publishedNoAi.status, 200, publishedNoAi.text);
    const pub = (await publicRequest(base, bot.widgetId, '/config', { method: 'GET', origin })).data;
    assert.equal(pub.contactWidget.channels.length, 20);
    assert.equal(pub.contactWidget.channels[0].label, 'Kênh mở rộng 19');
    assert.equal(pub.contactWidget.channels.find(channel => channel.id === 'many-qa-10').style.buttonSize, 48);
    assert.equal(pub.contactWidget.channels.find(channel => channel.id === 'many-qa-0').style.buttonSize, 52);
    const multiChat = await publicRequest(base, bot.widgetId, '/chat', { origin, body: { message: 'No AI channel enabled', visitorId: 'v_no_ai', stream: false } });
    assert.equal(multiChat.status, 403); assert.equal(multiChat.data.code, 'AI_DISABLED');

    // A configured provider makes a Multi-channel widget with an AI channel publishable.
    const providerRes = await owner.post('/api/providers', { name: 'Local mock', type: 'custom', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'test-provider-key', defaultModel: 'mock-model' });
    assert.equal(providerRes.status, 201);
    const provider = providerRes.data.provider;
    const withAi = deepClone(noAiChannel);
    const aiChannel = makeChannels(bot.draftConfig.appearance.contactWidget.channels[0])[0];
    withAi.channels = [aiChannel, ...withAi.channels.slice(0, 19)];
    withAi.channels[1].visibility = { desktop: true, mobile: true };
    withAi.channels[1].icon = { ...withAi.channels[1].icon, source: 'upload', assetId: processedPngAssetId, url: '' };
    const cfgAi = deepClone(detail.draftConfig);
    cfgAi.ai.providerId = provider.id; cfgAi.ai.model = 'mock-model'; cfgAi.appearance.contactWidget = withAi;
    const savedAi = await owner.patch(`/api/bots/${bot.id}/config`, { config: cfgAi });
    assert.equal(savedAi.status, 200, savedAi.text);
    const publishedAi = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'Multi-channel with AI channel' });
    assert.equal(publishedAi.status, 200, publishedAi.text);
    const eventOk = await publicRequest(base, bot.widgetId, '/events', { origin, body: { event: 'ai_chat_open', visitorId: 'visitor_contact_1', pageUrl: origin, device: 'desktop' } });
    assert.equal(eventOk.status, 200);
    const afterAiOpen = (await owner.get(`/api/analytics?botId=${bot.id}`)).data.contactWidget;
    assert.equal(afterAiOpen.aiChatOpens, 1);
    assert.ok(afterAiOpen.channels.some(channel => channel.actionType === 'ai_chat'), 'AI channel appears in analytics comparison for multi-channel');

    // Duplicating a bot must copy asset files and remap every channel/launcher reference, never leak across widgets.
    const dupRes = await owner.post(`/api/bots/${bot.id}/duplicate`, {});
    assert.equal(dupRes.status, 201, dupRes.text);
    const copy = dupRes.data.bot;
    assert.notEqual(copy.widgetId, bot.widgetId);
    const copyDetail = (await owner.get(`/api/bots/${copy.id}`)).data.bot;
    const originalDetail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
    const originalAsset = originalDetail.draftConfig.appearance.contactWidget.channels.find(channel => channel.id === 'many-qa-19').icon.assetId;
    const copiedAsset = copyDetail.draftConfig.appearance.contactWidget.channels.find(channel => channel.id === 'many-qa-19').icon.assetId;
    assert.ok(originalAsset && copiedAsset && originalAsset !== copiedAsset, 'duplicated channel uses a copied asset ID');
    assert.equal((await fetch(`${base}/api/public/assets/${copy.widgetId}/${copiedAsset}`)).status, 200);
    assert.equal((await fetch(`${base}/api/public/assets/${copy.widgetId}/${originalAsset}`)).status, 404, 'original asset cannot be read via copy widget ID');
    assert.equal((await fetch(`${base}/api/public/assets/${bot.widgetId}/${copiedAsset}`)).status, 404, 'copied asset is scoped to the copy widget');
    assert.equal(copyDetail.assetMeta[copiedAsset].hasTransparency, true, 'duplicated asset keeps transparency metadata for Admin');
    assert.equal(originalDetail.assetMeta[originalAsset].hasTransparency, true);
    t.diagnostic(`duplicate asset remap ${originalAsset} -> ${copiedAsset}`);
  });
});
