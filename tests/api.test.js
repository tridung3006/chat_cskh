import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ENCRYPTION_KEY = 'test-encryption-key-64-characters-long-0123456789abcdef0123456789abcdef';

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (error) { reject(error); } });
    req.on('error', reject);
  });
}

async function startMockProvider() {
  const mock = { mode: 'ok', requests: [], models: ['mock-model', 'mock-model-pro'] };
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && /\/models$/.test(req.url || '')) {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: mock.models.map(id => ({ id })) })); return;
    }
    if (req.method !== 'POST' || !/\/chat\/completions$/.test(req.url || '')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return; }
    const body = await readJson(req);
    mock.requests.push(body);
    if (mock.mode === 'fail') {
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'Mock provider exploded' } })); return;
    }
    const lastUser = [...body.messages].reverse().find(message => message.role === 'user')?.content || '';
    const answer = `MOCK-ANSWER cho: ${String(lastUser).slice(0, 160)}`;
    const usage = { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 };
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      for (const part of answer.match(/.{1,20}/gs) || [answer]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
      if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
      res.write('data: [DONE]\n\n'); res.end();
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer } }], usage }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  mock.port = server.address().port;
  mock.url = `http://127.0.0.1:${mock.port}/v1`;
  mock.close = () => new Promise(resolve => server.close(resolve));
  return mock;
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
    const text = await response.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
  get(route) { return this.request('GET', route); }
  post(route, body) { return this.request('POST', route, { body: body ?? {} }); }
  patch(route, body) { return this.request('PATCH', route, { body }); }
  put(route, body) { return this.request('PUT', route, { body }); }
  delete(route, body) { return this.request('DELETE', route, { body }); }
}

async function startServer(env, port) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: root, env: { ...process.env, ...env, PORT: String(port), PUBLIC_BASE_URL: base }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    try { const res = await fetch(base + '/api/health'); if (res.ok) return { child, base, output: () => output }; } catch {}
    await sleep(100);
  }
  child.kill();
  throw new Error(`Server did not become healthy: ${output}`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await Promise.race([exited, sleep(3000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

function parseSse(text) {
  return text.replace(/\r\n/g, '\n').split('\n\n').map(block => {
    let event = 'message'; const lines = [];
    for (const line of block.split('\n')) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart()); }
    if (!lines.length) return null;
    try { return { event, data: JSON.parse(lines.join('\n')) }; } catch { return null; }
  }).filter(Boolean);
}

async function publicRequest(base, widgetId, route, { method = 'POST', origin, body, headers = {} } = {}) {
  return fetch(`${base}/api/public/widget/${widgetId}${route}`, {
    method,
    headers: { ...(origin ? { origin } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test('Chat Studio API end-to-end: multi-bot, RAG isolation, streaming, permissions, persistence', { timeout: 180000 }, async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-test-'));
  const mock = await startMockProvider();
  const port = await freePort();
  let appEnv = {
    NODE_ENV: 'test', DATA_DIR: dataDir, ENCRYPTION_KEY, ADMIN_EMAIL: 'owner@test.local', ADMIN_PASSWORD: 'OwnerPass!2345', ADMIN_NAME: 'Chủ sở hữu',
    COOKIE_SECURE: 'false', ALLOW_LOCAL_URLS: 'true', AUTO_MIGRATE_LEGACY: 'false', LOGIN_LIMIT_EMAIL: '1000', LOGIN_LIMIT_IP: '5000',
    CHAT_LIMIT_SESSION_PER_MINUTE: '3', CHAT_LIMIT_IP_PER_MINUTE: '1000', CHAT_LIMIT_BOT_PER_MINUTE: '5000'
  };
  let server = await startServer(appEnv, port);
  const base = server.base;
  let owner = new Client(base);
  let provider, botA, botB, alphaSource, betaSource;
  const originA = 'http://127.0.0.1:4101', originB = 'http://127.0.0.1:4102';
  let streamConversation, streamToken, streamMessageId;
  let siteServer, sitePort, siteMode = 'ok';
  try {
    await t.test('xác thực quản trị: từ chối truy cập ẩn danh, đăng nhập sai và bootstrap owner', async () => {
      assert.equal((await owner.get('/api/bots')).status, 401);
      assert.equal((await owner.post('/api/auth/login', { email: 'owner@test.local', password: 'wrong-password' })).status, 401);
      const login = await owner.post('/api/auth/login', { email: 'owner@test.local', password: 'OwnerPass!2345' });
      assert.equal(login.status, 200); assert.equal(login.data.user.role, 'owner');
      assert.ok(owner.cookie.startsWith('cs_admin_session='));
      const me = await owner.get('/api/auth/me'); assert.equal(me.status, 200); assert.equal(me.data.user.email, 'owner@test.local');
      assert.equal((await new Client(base).post('/api/auth/login', { email: 'owner@test.local', password: 'bad' })).status, 401);
    });

    await t.test('quản lý provider, bảng giá, tạo hai chatbot và publish tách biệt', async () => {
      const providerRes = await owner.post('/api/providers', { name: 'Mock', type: 'custom', baseUrl: mock.url, apiKey: 'test-secret-key', defaultModel: 'mock-model' });
      assert.equal(providerRes.status, 201); provider = providerRes.data.provider;
      assert.ok(!JSON.stringify(providerRes.data).includes('test-secret-key'));
      assert.ok(!('apiKey' in provider));
      assert.equal((await owner.post(`/api/providers/${provider.id}/test`)).data.ok, true);
      const settings = await owner.get('/api/settings');
      const pricing = [...settings.data.pricing, { modelPattern: 'mock-model', inputPerMillion: 1, outputPerMillion: 2 }];
      assert.equal((await owner.put('/api/settings/pricing', { pricing })).status, 200);
      const saved = await owner.get('/api/bots');
      assert.equal(saved.status, 200);

      botA = (await owner.post('/api/bots', { name: 'Alpha Shop', websiteUrl: originA })).data.bot;
      botB = (await owner.post('/api/bots', { name: 'Beta Resort', websiteUrl: originB })).data.bot;
      assert.equal(botA.widgetId === botB.widgetId, false);
      assert.notEqual(botA.id, botB.id);
      const cfgA = {
        ai: { providerId: provider.id, model: 'mock-model', temperature: 0.1, maxOutputTokens: 300, contextLimit: 6, timeoutMs: 5000 },
        instructions: { role: 'ROLE-ALPHA-UNIQUE: trợ lý thời trang Alpha', scope: 'Chỉ tư vấn thời trang Alpha', rules: 'Dùng dữ liệu Alpha, không bao giờ tiết lộ dữ liệu Beta.' },
        conversation: { welcomeMessage: 'Chào mừng đến Alpha Shop', suggestedQuestions: ['Mã ưu đãi?'], quickReplies: [{ id: 'qr-alpha', label: 'Xem chính sách', reply: 'Chính sách đổi trả của Alpha?', url: '' }] },
        appearance: { title: 'Alpha Assistant', subtitle: 'Thời trang Alpha', primaryColor: '#1a56db', contactChannels: [{ id: 'ch-zalo', type: 'zalo', label: 'Zalo Alpha', href: 'https://zalo.me/alpha', enabled: true, icon: 'zalo' }] }
      };
      const cfgB = {
        ai: { providerId: provider.id, model: 'mock-model', temperature: 0.4, maxOutputTokens: 260, contextLimit: 4, timeoutMs: 5000 },
        instructions: { role: 'ROLE-BETA-UNIQUE: trợ lý đặt phòng Beta', scope: 'Chỉ tư vấn nghỉ dưỡng Beta', rules: 'Dùng dữ liệu Beta, không bao giờ tiết lộ dữ liệu Alpha.' },
        conversation: { welcomeMessage: 'Chào mừng đến Beta Resort' },
        appearance: { title: 'Beta Concierge', subtitle: 'Đặt phòng nghỉ dưỡng', primaryColor: '#0f766e' }
      };
      assert.equal((await owner.patch(`/api/bots/${botA.id}/config`, { config: cfgA })).status, 200);
      assert.equal((await owner.patch(`/api/bots/${botB.id}/config`, { config: cfgB })).status, 200);
      const pubA = await owner.post(`/api/bots/${botA.id}/publish`, { note: 'v1 A' }); assert.equal(pubA.status, 200); assert.equal(pubA.data.version, 1);
      const pubB = await owner.post(`/api/bots/${botB.id}/publish`, { note: 'v1 B' }); assert.equal(pubB.status, 200); assert.equal(pubB.data.version, 1);
      botA = (await owner.get(`/api/bots/${botA.id}`)).data.bot; botB = (await owner.get(`/api/bots/${botB.id}`)).data.bot;
      assert.equal(botA.status, 'active'); assert.equal(botB.status, 'active');
      assert.ok(botA.embedCode.includes(`data-bot-id="${botA.widgetId}"`)); assert.ok(botB.embedCode.includes(`data-bot-id="${botB.widgetId}"`));
      assert.ok(botA.embedCode.includes('/widget.js')); assert.ok(!botA.embedCode.includes('test-secret-key'));
      assert.ok(JSON.stringify(botA).includes('ROLE-ALPHA-UNIQUE')); assert.ok(!JSON.stringify(botA).includes('ROLE-BETA-UNIQUE'));
    });

    await t.test('domain allowlist và public config không rò secrets; publish mới có hiệu lực không đổi mã nhúng', async () => {
      const oldEmbed = botA.embedCode;
      assert.equal((await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: 'http://evil.example' })).status, 403);
      const ok = await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originA }); assert.equal(ok.status, 200);
      const cfg = await ok.json();
      assert.equal(cfg.title, 'Alpha Assistant'); assert.equal(cfg.welcomeMessage, 'Chào mừng đến Alpha Shop');
      assert.equal(cfg.contactChannels[0].label, 'Zalo Alpha'); assert.equal(cfg.quickReplies[0].reply, 'Chính sách đổi trả của Alpha?');
      const raw = JSON.stringify(cfg);
      for (const forbidden of ['ROLE-ALPHA-UNIQUE', 'ROLE-BETA-UNIQUE', 'test-secret-key', 'SCOPE', 'providerId', 'systemPrompt', 'instructions']) assert.ok(!raw.includes(forbidden), `public config leaked ${forbidden}`);
      assert.ok(!ok.headers.get('access-control-allow-origin') || ok.headers.get('access-control-allow-origin') === originA);
      const denied = await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originB }); assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
      // Cập nhật nháp chưa publish: widget vẫn dùng bản cũ.
      const draftCfg = botA.draftConfig; draftCfg.appearance.title = 'Alpha MỚI'; draftCfg.conversation.welcomeMessage = 'Chào mới';
      await owner.patch(`/api/bots/${botA.id}/config`, { config: draftCfg });
      assert.equal((await (await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originA })).json()).title, 'Alpha Assistant');
      const published = await owner.post(`/api/bots/${botA.id}/publish`, { note: 'đổi tiêu đề' }); assert.equal(published.data.version, 2);
      assert.equal((await (await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originA })).json()).title, 'Alpha MỚI');
      botA = (await owner.get(`/api/bots/${botA.id}`)).data.bot; assert.equal(botA.embedCode, oldEmbed); assert.equal(botA.widgetId, oldEmbed.match(/data-bot-id="([^"]+)"/)[1]);
    });

    await t.test('Knowledge Base riêng và RAG chỉ gửi tài liệu của đúng chatbot', async () => {
      const sourceA = await owner.post(`/api/bots/${botA.id}/knowledge/sources`, { type: 'faq', name: 'FAQ Alpha chính thức', isOfficial: true, config: { items: [{ question: 'Mã ưu đãi của thương hiệu Alpha là gì?', answer: 'Mã ưu đãi Alpha là ALPHA-UNIQUE-9271. Chỉ áp dụng tại Alpha Shop.' }] } });
      assert.equal(sourceA.status, 202); alphaSource = sourceA.data.source;
      const sourceB = await owner.post(`/api/bots/${botB.id}/knowledge/sources`, { type: 'faq', name: 'FAQ Beta chính thức', isOfficial: true, config: { items: [{ question: 'Mã ưu đãi của thương hiệu Beta là gì?', answer: 'Mã ưu đãi Beta là BETA-UNIQUE-3814. Chỉ áp dụng tại Beta Resort.' }] } });
      assert.equal(sourceB.status, 202); betaSource = sourceB.data.source;
      const waitDone = async (botId, label) => {
        for (let i = 0; i < 160; i++) {
          const k = (await owner.get(`/api/bots/${botId}/knowledge`)).data;
          const latest = k.jobs[0];
          if (latest && latest.status === 'completed' && k.summary.chunkCount >= 1) return k;
          if (latest && latest.status === 'failed') throw new Error(`${label} indexing failed: ${latest.error}`);
          await sleep(50);
        }
        throw new Error(`${label} indexing timeout`);
      };
      const kA = await waitDone(botA.id, 'A'); const kB = await waitDone(botB.id, 'B');
      assert.equal(kA.summary.chunkCount, 1); assert.equal(kB.summary.chunkCount, 1);
      assert.equal((await owner.get(`/api/bots/${botA.id}/knowledge/search?q=${encodeURIComponent('mã ưu đãi alpha')}`)).data.results[0].snippet.includes('ALPHA-UNIQUE-9271'), true);
      assert.ok(!JSON.stringify((await owner.get(`/api/bots/${botA.id}/knowledge/search?q=${encodeURIComponent('beta')}`)).data).includes('BETA-UNIQUE-3814'));
      const askA = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: 'Mã ưu đãi của thương hiệu Beta là gì?', visitorId: 'visitor_alpha_1', pageUrl: `${originA}/collections/all`, stream: false } });
      assert.equal(askA.status, 200); const bodyA = await askA.json(); assert.equal(bodyA.result.ok, true);
      const lastA = JSON.stringify(mock.requests.at(-1).messages);
      assert.ok(lastA.includes('ALPHA-UNIQUE-9271')); assert.ok(!lastA.includes('BETA-UNIQUE-3814')); assert.ok(lastA.includes('ROLE-ALPHA-UNIQUE')); assert.ok(!lastA.includes('ROLE-BETA-UNIQUE'));
      assert.ok(!JSON.stringify(bodyA).includes('BETA-UNIQUE-3814'));
      assert.ok(bodyA.result.sources.length >= 1);
      const askB = await publicRequest(base, botB.widgetId, '/chat', { origin: originB, body: { message: 'Mã ưu đãi của thương hiệu Alpha là gì?', visitorId: 'visitor_beta_1', pageUrl: `${originB}/rooms`, stream: false } });
      const bodyB = await askB.json(); assert.equal(bodyB.result.ok, true);
      const lastB = JSON.stringify(mock.requests.at(-1).messages);
      assert.ok(lastB.includes('BETA-UNIQUE-3814')); assert.ok(!lastB.includes('ALPHA-UNIQUE-9271')); assert.ok(lastB.includes('ROLE-BETA-UNIQUE')); assert.ok(!lastB.includes('ROLE-ALPHA-UNIQUE'));
      // Câu hỏi hoàn toàn không có nguồn: trả fallback, không gọi AI, ghi nhận unanswered.
      const beforeCalls = mock.requests.length;
      const missed = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: 'zzzxq wvvvk qqqjy', visitorId: 'visitor_alpha_2', stream: false } });
      const missedBody = await missed.json();
      assert.equal(missedBody.result.ok, true); assert.equal(missedBody.result.unanswered, true); assert.equal(mock.requests.length, beforeCalls);
      assert.equal(missedBody.result.answer, botA.draftConfig.conversation.fallbackMessage);
      assert.equal(missedBody.result.sources.length, 0);
      assert.equal((await publicRequest(base, botA.widgetId, '/chat', { origin: originB, body: { message: 'Mã ưu đãi Alpha?', visitorId: 'visitor_wrong_origin', stream: false } })).status, 403);
    });

    await t.test('ẩn nguồn tham khảo khỏi widget/API công khai nhưng vẫn giữ cho quản trị, bật lại được; nguồn không trùng lặp', async () => {
      const question = 'Mã ưu đãi của thương hiệu Alpha là gì?';
      const longContent = 'Mã ưu đãi của thương hiệu Alpha là ALPHA-UNIQUE-9271. Chỉ áp dụng tại Alpha Shop cho đơn hàng hợp lệ. '.repeat(90);
      const extraSource = await owner.post(`/api/bots/${botA.id}/knowledge/sources`, { type: 'text', name: 'FAQ Alpha nhiều đoạn', isOfficial: true, config: { title: 'FAQ Alpha nhiều đoạn', content: longContent } });
      assert.equal(extraSource.status, 202);
      let extraJob;
      for (let i = 0; i < 160; i++) {
        const knowledge = (await owner.get(`/api/bots/${botA.id}/knowledge`)).data;
        const job = knowledge.jobs.find(item => item.id === extraSource.data.job.id);
        if (job && ['completed', 'failed'].includes(job.status)) { extraJob = job; break; }
        await sleep(50);
      }
      assert.equal(extraJob?.status, 'completed', JSON.stringify(extraJob));
      const dedupAsk = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: question, visitorId: 'visitor_sources_deduped', stream: false } });
      const dedupBody = await dedupAsk.json();
      assert.equal(dedupBody.result.ok, true);
      const multiChunkSources = dedupBody.result.sources.filter(source => source.title === 'FAQ Alpha nhiều đoạn');
      assert.ok(multiChunkSources.length >= 1, 'multi-chunk source appears among displayed sources');
      assert.equal(multiChunkSources.length, 1, 'one knowledge source is displayed once even when several of its chunks are retrieved');
      assert.equal(new Set(dedupBody.result.sources.map(source => `${source.title}|${source.url || ''}`)).size, dedupBody.result.sources.length);
      const fresh = (await owner.get(`/api/bots/${botA.id}`)).data.bot;
      assert.equal(fresh.draftConfig.conversation.showSources, true, 'mặc định cũ vẫn hiển thị nguồn tham khảo');
      const hiddenCfg = structuredClone(fresh.draftConfig); hiddenCfg.conversation.showSources = false;
      assert.equal((await owner.patch(`/api/bots/${botA.id}/config`, { config: hiddenCfg })).status, 200);
      assert.equal((await owner.post(`/api/bots/${botA.id}/publish`, { note: 'ẩn nguồn tham khảo' })).status, 200);
      const pubCfg = await (await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originA })).json();
      assert.equal(pubCfg.showSources, false);
      const hiddenAsk = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: question, visitorId: 'visitor_hidden_sources_1', stream: false } });
      assert.equal(hiddenAsk.status, 200); const hiddenBody = await hiddenAsk.json();
      assert.equal(hiddenBody.result.ok, true); assert.deepEqual(hiddenBody.result.sources, []);
      assert.ok(!JSON.stringify(hiddenBody).includes('FAQ Alpha chính thức'), 'public response must not leak hidden source metadata');
      const adminDetail = (await owner.get(`/api/conversations/${hiddenBody.conversationId}`)).data.conversation;
      const adminAssistant = adminDetail.messages.find(message => message.id === hiddenBody.result.messageId);
      assert.ok(adminAssistant?.sources?.length >= 1, 'admin conversation audit still retains retrieved sources');
      assert.ok(adminAssistant.sources.some(source => String(source.title || source.sourceName || '').includes('FAQ Alpha')));
      const history = await publicRequest(base, botA.widgetId, `/conversations/${hiddenBody.conversationId}?token=${encodeURIComponent(hiddenBody.token)}&visitorId=visitor_hidden_sources_1`, { method: 'GET', origin: originA });
      assert.equal(history.status, 200); const historyBody = await history.json();
      assert.equal(historyBody.messages.find(message => message.id === hiddenBody.result.messageId).sources.length, 0, 'public conversation history must not leak hidden sources');
      const hiddenStream = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: question, visitorId: 'visitor_hidden_sources_stream', stream: true } });
      assert.equal(hiddenStream.status, 200); const hiddenEvents = parseSse(await hiddenStream.text());
      assert.equal(hiddenEvents[0].event, 'start'); assert.deepEqual(hiddenEvents[0].data.sources, [], 'SSE start must not send hidden source metadata');
      assert.ok(hiddenEvents.some(event => event.event === 'done'));

      const freshShown = (await owner.get(`/api/bots/${botA.id}`)).data.bot;
      const shownCfg = structuredClone(freshShown.draftConfig); shownCfg.conversation.showSources = true;
      assert.equal((await owner.patch(`/api/bots/${botA.id}/config`, { config: shownCfg })).status, 200);
      assert.equal((await owner.post(`/api/bots/${botA.id}/publish`, { note: 'hiện lại nguồn tham khảo' })).status, 200);
      assert.equal((await (await publicRequest(base, botA.widgetId, '/config', { method: 'GET', origin: originA })).json()).showSources, true);
      const shownAsk = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: question, visitorId: 'visitor_sources_shown', stream: false } });
      const shownBody = await shownAsk.json();
      assert.equal(shownBody.result.ok, true); assert.ok(shownBody.result.sources.length >= 1);
      assert.equal(shownBody.result.sources.filter(source => source.title === 'FAQ Alpha nhiều đoạn').length, 1, 'source entries are unique instead of one per retrieved chunk');
    });

    await t.test('streaming SSE, lịch sử có mã truy cập riêng, feedback, sự kiện kênh liên hệ, CSV', async () => {
      const res = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: 'Mã ưu đãi của thương hiệu Alpha là gì?', visitorId: 'visitor_alpha_stream', pageUrl: `${originA}/ao`, stream: true } });
      assert.equal(res.status, 200); assert.ok((res.headers.get('content-type') || '').includes('text/event-stream'));
      const events = parseSse(await res.text());
      assert.equal(events[0].event, 'start'); const start = events[0].data;
      assert.ok(start.conversationId && start.token && start.userMessageId);
      assert.ok(events.some(e => e.event === 'delta' && e.data.text.length > 0));
      const done = events.find(e => e.event === 'done'); assert.ok(done); assert.ok(done.data.messageId);
      assert.equal(events.filter(e => e.event === 'error').length, 0);
      const streamedText = events.filter(e => e.event === 'delta').map(e => e.data.text).join('');
      assert.ok(streamedText.startsWith('MOCK-ANSWER'));
      streamConversation = start.conversationId; streamToken = start.token; streamMessageId = done.data.messageId;
      const history = await publicRequest(base, botA.widgetId, `/conversations/${streamConversation}?token=${encodeURIComponent(streamToken)}&visitorId=visitor_alpha_stream`, { method: 'GET', origin: originA });
      assert.equal(history.status, 200); const hist = await history.json(); assert.equal(hist.messages.filter(m => m.role === 'assistant').length, 1);
      assert.ok(hist.messages.find(m => m.role === 'assistant').content.startsWith('MOCK-ANSWER'));
      assert.equal((await publicRequest(base, botA.widgetId, `/conversations/${streamConversation}?token=wrong&visitorId=visitor_alpha_stream`, { method: 'GET', origin: originA })).status, 403);
      assert.equal((await publicRequest(base, botB.widgetId, `/conversations/${streamConversation}?token=${encodeURIComponent(streamToken)}&visitorId=visitor_alpha_stream`, { method: 'GET', origin: originB })).status, 404);
      // Feedback tiêu cực tự đánh dấu needs_support trong admin.
      const feedback = await publicRequest(base, botA.widgetId, '/feedback', { origin: originA, body: { conversationId: streamConversation, token: streamToken, messageId: streamMessageId, rating: -1 } });
      assert.equal(feedback.status, 200);
      const adminConv = (await owner.get(`/api/conversations/${streamConversation}`)).data.conversation;
      assert.equal(adminConv.status, 'needs_support'); assert.equal(adminConv.rating, -1); assert.equal(adminConv.messages.find(m => m.id === streamMessageId).feedback.rating, -1);
      // Feedback phải từ đúng chatbot/conversation.
      assert.equal((await publicRequest(base, botB.widgetId, '/feedback', { origin: originB, body: { conversationId: streamConversation, token: streamToken, messageId: streamMessageId, rating: 1 } })).status, 403);
      const contact = await publicRequest(base, botA.widgetId, '/events', { origin: originA, body: { event: 'contact_click', visitorId: 'visitor_alpha_stream', conversationId: streamConversation, token: streamToken, channel: 'zalo', channelType: 'zalo', label: 'Zalo Alpha', pageUrl: originA } });
      assert.equal(contact.status, 200);
      const csvRes = await fetch(base + '/api/conversations/export.csv?botId=' + botA.id, { headers: { cookie: owner.cookie } });
      const csvBytes = Buffer.from(await csvRes.arrayBuffer()); const csvText = csvBytes.toString('utf8');
      assert.equal(csvRes.status, 200); assert.ok((csvRes.headers.get('content-type') || '').includes('text/csv'));
      assert.deepEqual([...csvBytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF]); assert.ok(csvText.includes('Mã ưu đãi của thương hiệu Alpha là gì?'));
      const listA = (await owner.get(`/api/conversations?botId=${botA.id}&pageSize=50`)).data.conversations;
      assert.ok(listA.some(item => item.id === streamConversation)); assert.ok(listA.every(item => item.botId === botA.id));
      assert.ok(!JSON.stringify(listA).includes('BETA-UNIQUE-3814'));
    });

    await t.test('analytics thực tế, Playground so sánh nháp/publish, lỗi provider và giới hạn sử dụng', async () => {
      const an = await owner.get(`/api/analytics?botId=${botA.id}`); assert.equal(an.status, 200);
      const m = an.data.metrics;
      assert.ok(m.totalConversations >= 3); assert.ok(m.totalMessages >= 4); assert.ok(m.uniqueVisitors >= 2); assert.ok(m.inputTokens > 0); assert.ok(m.outputTokens > 0); assert.ok(m.estimatedCostUsd > 0);
      assert.ok(m.providerCalls >= 2); assert.ok(m.avgResponseTimeMs !== null);
      assert.ok(an.data.timeseries.some(day => day.conversations > 0)); assert.ok(an.data.topQuestions.some(q => q.question.includes('Alpha'))); assert.ok(an.data.unansweredQuestions.length >= 1); assert.ok(an.data.contactChannels.some(c => c.label === 'Zalo Alpha'));
      // Bản nháp dùng cho Playground, bản publish dùng cho so sánh.
      const fresh = (await owner.get(`/api/bots/${botA.id}`)).data.bot; const draft = fresh.draftConfig; draft.instructions.role = 'DRAFT-ROLE-MARKER: trợ lý thử nghiệm';
      assert.equal((await owner.patch(`/api/bots/${botA.id}/config`, { config: draft })).status, 200);
      const beforeCalls = mock.requests.length;
      const play = await owner.post(`/api/bots/${botA.id}/playground/chat`, { message: 'Mã ưu đãi của thương hiệu Alpha là gì?', compare: true });
      assert.equal(play.status, 200); assert.equal(play.data.result.ok, true); assert.ok(play.data.comparison && play.data.comparison.ok);
      const draftRequest = JSON.stringify(mock.requests[beforeCalls].messages), pubRequest = JSON.stringify(mock.requests[beforeCalls + 1].messages);
      assert.ok(draftRequest.includes('DRAFT-ROLE-MARKER')); assert.ok(pubRequest.includes('ROLE-ALPHA-UNIQUE')); assert.ok(!pubRequest.includes('DRAFT-ROLE-MARKER'));
      assert.ok(draftRequest.includes('ALPHA-UNIQUE-9271')); assert.ok(!draftRequest.includes('BETA-UNIQUE-3814'));
      const playgroundList = (await owner.get(`/api/conversations?botId=${botA.id}&pageSize=100`)).data.conversations;
      assert.ok(!playgroundList.some(item => item.id === play.data.conversationId));
      assert.ok(play.data.comparison.latencyMs >= 0 && play.data.comparison.inputTokens === 123 && play.data.comparison.costUsd > 0);
      // Provider lỗi: không giả vờ thành công, ghi usage log lỗi + recentErrors.
      mock.mode = 'fail';
      const failed = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: 'Chính sách đổi trả Alpha?', visitorId: 'visitor_alpha_error', stream: false } });
      const failedBody = await failed.json();
      assert.equal(failed.status, 200); assert.equal(failedBody.result.ok, false); assert.ok(failedBody.result.error.code); assert.ok(failedBody.result.error.message.length > 3);
      mock.mode = 'ok';
      const afterFail = (await owner.get(`/api/analytics?botId=${botA.id}`)).data;
      assert.ok(afterFail.metrics.apiErrors >= 1); assert.ok(afterFail.recentErrors.some(error => error.botId === botA.id && error.code === 'PROVIDER_UNAVAILABLE'));
      // Giới hạn lượt gọi tháng của B: B đã có 1 lượt; đặt 1 => lượt mới bị chặn 429 trước khi gọi provider.
      assert.equal((await owner.patch(`/api/bots/${botB.id}`, { monthlyRequestLimit: 1 })).status, 200);
      const callsBeforeLimit = mock.requests.length;
      const limited = await publicRequest(base, botB.widgetId, '/chat', { origin: originB, body: { message: 'Mã ưu đãi Beta?', visitorId: 'visitor_beta_limit', stream: false } });
      assert.equal(limited.status, 429); assert.equal((await limited.json()).code, 'USAGE_LIMIT_EXCEEDED'); assert.equal(mock.requests.length, callsBeforeLimit);
      assert.equal((await owner.patch(`/api/bots/${botB.id}`, { monthlyRequestLimit: 0 })).status, 200);
      // Provider đang được dùng thì không thể xóa.
      assert.equal((await owner.delete(`/api/providers/${provider.id}`)).status, 409);
    });

    await t.test('phân quyền agent theo từng chatbot: editor được sửa A, viewer chỉ xem B, không tạo bot được', async () => {
      const create = await owner.post('/api/users', { name: 'Agent Một', email: 'agent1@test.local', role: 'agent', password: 'AgentPass!2345', botAccess: [{ botId: botA.id, accessLevel: 'editor' }, { botId: botB.id, accessLevel: 'viewer' }] });
      assert.equal(create.status, 201);
      const agent = new Client(base); assert.equal((await agent.post('/api/auth/login', { email: 'agent1@test.local', password: 'AgentPass!2345' })).status, 200);
      const list = await agent.get('/api/bots'); assert.equal(list.status, 200); assert.deepEqual(new Set(list.data.bots.map(b => b.id)), new Set([botA.id, botB.id]));
      assert.equal((await agent.get(`/api/bots/${botA.id}`)).data.bot.accessLevel, 'editor');
      assert.equal((await agent.get(`/api/bots/${botB.id}`)).data.bot.accessLevel, 'viewer');
      assert.equal((await agent.patch(`/api/bots/${botB.id}/config`, { config: { instructions: { role: 'hack' } } })).status, 403);
      assert.equal((await agent.post(`/api/bots/${botB.id}/publish`, {})).status, 403);
      assert.equal((await agent.post('/api/bots', { name: 'Unauthorized Bot', websiteUrl: originA })).status, 403);
      assert.equal((await agent.get('/api/users')).status, 403);
      const agentDraft = (await agent.get(`/api/bots/${botA.id}`)).data.bot.draftConfig; agentDraft.instructions.role = 'AGENT-EDITED-ROLE';
      assert.equal((await agent.patch(`/api/bots/${botA.id}/config`, { config: agentDraft })).status, 200);
      assert.equal((await agent.post(`/api/bots/${botA.id}/publish`, { note: 'agent publish' })).status, 200);
      assert.equal((await agent.get(`/api/bots/${botB.id}/knowledge`)).data.sources.length, 1);
      assert.equal((await agent.post(`/api/bots/${botB.id}/knowledge/reindex`, {})).status, 403);
      // Thành viên không được phân công thì không thấy chatbot nào.
      await owner.post('/api/users', { name: 'Agent Không Quyền', email: 'agent2@test.local', role: 'agent', password: 'AgentPass!2345', botAccess: [] });
      const agent2 = new Client(base); await agent2.post('/api/auth/login', { email: 'agent2@test.local', password: 'AgentPass!2345' });
      assert.equal((await agent2.get('/api/bots')).data.bots.length, 0);
      assert.equal((await agent2.get(`/api/bots/${botA.id}`)).status, 404);
    });

    await t.test('indexing lỗi giữ nguyên thế hệ kiến thức cũ; retry thành công thay thế', async () => {
      sitePort = await freePort();
      siteServer = http.createServer((_req, res) => {
        if (siteMode === 'fail') { res.writeHead(500, { 'content-type': 'text/html' }); res.end('<h1>down</h1>'); return; }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html><head><title>Chính sách bảo hành VÀNG</title></head><body><main><h1>Bảo hành</h1><p>Chính sách bảo hành VÀNG-UNIQUE-FAIL-77 kéo dài 24 tháng cho mọi sản phẩm chính hãng.</p></main></body></html>');
      });
      await new Promise(resolve => siteServer.listen(sitePort, '127.0.0.1', resolve));
      const siteUrl = `http://127.0.0.1:${sitePort}/warranty`;
      const created = await owner.post(`/api/bots/${botA.id}/knowledge/sources`, { type: 'urls', name: 'Trang bảo hành', isOfficial: true, config: { urls: [siteUrl] } });
      assert.equal(created.status, 202); const sourceId = created.data.source.id;
      let done;
      for (let i = 0; i < 160; i++) { const k = (await owner.get(`/api/bots/${botA.id}/knowledge`)).data; const job = k.jobs.find(j => j.id === created.data.job.id); if (job && ['completed', 'failed'].includes(job.status)) { done = { job, k }; break; } await sleep(50); }
      assert.ok(done && done.job.status === 'completed', JSON.stringify(done?.job));
      const oldGen = done.k.summary.activeGeneration; const oldChunks = done.k.summary.chunkCount;
      assert.ok((await owner.get(`/api/bots/${botA.id}/knowledge/search?q=${encodeURIComponent('bảo hành vàng')}`)).data.results.some(r => r.snippet.includes('VÀNG-UNIQUE-FAIL-77')));
      siteMode = 'fail';
      const reindex = await owner.post(`/api/bots/${botA.id}/knowledge/reindex`, { sourceId });
      assert.equal(reindex.status, 202); let failedJob;
      for (let i = 0; i < 160; i++) { const k = (await owner.get(`/api/bots/${botA.id}/knowledge`)).data; const job = k.jobs.find(j => j.id === reindex.data.job.id); if (job && ['completed', 'failed'].includes(job.status)) { failedJob = { job, k }; break; } await sleep(50); }
      assert.equal(failedJob.job.status, 'failed'); assert.ok(failedJob.job.error.includes('HTTP 500'));
      assert.equal(failedJob.k.summary.activeGeneration, oldGen); assert.equal(failedJob.k.summary.chunkCount, oldChunks);
      assert.ok((await owner.get(`/api/bots/${botA.id}/knowledge/search?q=${encodeURIComponent('bảo hành vàng')}`)).data.results.some(r => r.snippet.includes('VÀNG-UNIQUE-FAIL-77')));
      const failedSource = failedJob.k.sources.find(s => s.id === sourceId); assert.equal(failedSource.status, 'failed'); assert.ok(failedSource.lastError.includes('HTTP 500'));
      siteMode = 'ok';
      const retry = await owner.post(`/api/bots/${botA.id}/knowledge/reindex`, { sourceId }); let retriedJob;
      for (let i = 0; i < 160; i++) { const k = (await owner.get(`/api/bots/${botA.id}/knowledge`)).data; const job = k.jobs.find(j => j.id === retry.data.job.id); if (job && ['completed', 'failed'].includes(job.status)) { retriedJob = { job, k }; break; } await sleep(50); }
      assert.equal(retriedJob.job.status, 'completed'); assert.notEqual(retriedJob.k.summary.activeGeneration, oldGen);
    });

    await t.test('rate limit theo phiên khách được thực thi ở backend', async () => {
      // Giới hạn test là 3 yêu cầu / phút / visitor. Dùng visitor mới để đếm độc lập.
      const statuses = [];
      for (let i = 0; i < 4; i++) {
        const res = await publicRequest(base, botA.widgetId, '/chat', { origin: originA, body: { message: 'Mã ưu đãi của thương hiệu Alpha là gì?', visitorId: 'visitor_rate_limit', stream: false } });
        statuses.push(res.status);
        if (res.status === 429) assert.equal((await res.json()).code, 'RATE_LIMITED');
      }
      assert.deepEqual(statuses.slice(0, 3), [200, 200, 200]); assert.equal(statuses[3], 429);
    });

    await t.test('dữ liệu bền vững sau restart: cấu hình, kiến thức, hội thoại, feedback còn nguyên', async () => {
      await stopServer(server.child);
      server = await startServer(appEnv, port); owner = new Client(base);
      assert.equal((await owner.get('/api/auth/me')).status, 401);
      assert.equal((await owner.post('/api/auth/login', { email: 'owner@test.local', password: 'OwnerPass!2345' })).status, 200);
      const bots = (await owner.get('/api/bots')).data.bots; assert.equal(bots.length, 2);
      const afterA = (await owner.get(`/api/bots/${botA.id}`)).data.bot; assert.equal(afterA.name, 'Alpha Shop'); assert.ok(afterA.draftConfig.instructions.role.includes('AGENT-EDITED-ROLE'));
      assert.ok(afterA.knowledge.chunkCount >= 2); assert.ok(afterA.knowledge.activeGeneration);
      const conv = (await owner.get(`/api/conversations/${streamConversation}`)).data.conversation; assert.equal(conv.rating, -1); assert.equal(conv.status, 'needs_support'); assert.ok(conv.messages.length >= 2);
      const pub = await publicRequest(base, afterA.widgetId, '/config', { method: 'GET', origin: originA }); assert.equal(pub.status, 200); assert.equal((await pub.json()).title, 'Alpha MỚI');
      const search = (await owner.get(`/api/bots/${botA.id}/knowledge/search?q=${encodeURIComponent('bảo hành vàng')}`)).data; assert.ok(search.results.length >= 1);
    });
  } finally {
    await stopServer(server?.child);
    if (siteServer) await new Promise(resolve => siteServer.close(resolve));
    await mock.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
