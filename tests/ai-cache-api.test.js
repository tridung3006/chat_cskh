import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ENCRYPTION_KEY = 'cache-test-encryption-key-64-characters-long-0123456789abcdef0123456789abcdef';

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
class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async request(method, route, { body, headers = {} } = {}) {
    const response = await fetch(this.base + route, {
      method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const setCookies = response.headers.getSetCookie?.() || [];
    if (setCookies.length) this.cookie = setCookies.map(value => value.split(';')[0]).join('; ');
    const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
  get(route) { return this.request('GET', route); }
  post(route, body) { return this.request('POST', route, { body: body ?? {} }); }
  patch(route, body) { return this.request('PATCH', route, { body }); }
  put(route, body) { return this.request('PUT', route, { body }); }
}

// Mock provider with real token-usage reporting (cached_tokens, DeepSeek-compatible fields).
async function startMockProvider() {
  const mock = { mode: 'ok', forceAnswer: '', requests: [], sequence: 0 };
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || !/\/chat\/completions$/.test(req.url || '')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return; }
    const body = await readJson(req); mock.requests.push(body); mock.sequence++;
    if (mock.mode === 'fail') { res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'mock cache-provider outage' } })); return; }
    const lastUser = [...body.messages].reverse().find(message => message.role === 'user')?.content || '';
    const answer = mock.forceAnswer || `MOCK-CACHE-ANSWER #${mock.sequence} cho: ${String(lastUser).slice(0, 160)}`;
    const usage = { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168, prompt_tokens_details: { cached_tokens: 80 } };
    const reportedModel = 'mock-reported-model-v1';
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      for (const part of answer.match(/.{1,20}/gs) || [answer]) res.write(`data: ${JSON.stringify({ model: reportedModel, choices: [{ delta: { content: part } }] })}\n\n`);
      if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
      res.write('data: [DONE]\n\n'); res.end();
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: reportedModel, choices: [{ message: { role: 'assistant', content: answer } }], usage }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  mock.url = `http://127.0.0.1:${server.address().port}/v1`;
  mock.close = () => new Promise(resolve => server.close(resolve));
  return mock;
}
async function startServer(env, port, base) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, ...env, PORT: String(port), PUBLIC_BASE_URL: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', chunk => { output += chunk.toString(); }); child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 120; i++) {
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
function parseSse(text) {
  return text.replace(/\r\n/g, '\n').split('\n\n').map(block => {
    let event = 'message'; const lines = [];
    for (const line of block.split('\n')) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart()); }
    if (!lines.length) return null;
    try { return { event, data: JSON.parse(lines.join('\n')) }; } catch { return null; }
  }).filter(Boolean);
}
async function publicChat(base, widgetId, origin, body) {
  const response = await fetch(`${base}/api/public/widget/${widgetId}/chat`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, text, headers: response.headers };
}

async function setupFixture(env, { faqs }) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-cache-api-'));
  const dbFile = path.join(dataDir, 'chatstudio.sqlite');
  const mock = await startMockProvider();
  const port = await freePort(); const base = `http://127.0.0.1:${port}`; const origin = 'http://127.0.0.1:4111';
  const server = await startServer({ ...env, DATA_DIR: dataDir, ENCRYPTION_KEY, ADMIN_EMAIL: 'owner@cache.test', ADMIN_PASSWORD: 'CacheOwner-2026!', NODE_ENV: 'test', COOKIE_SECURE: 'false', ALLOW_LOCAL_URLS: 'true', AUTO_MIGRATE_LEGACY: 'false', LOGIN_LIMIT_EMAIL: '1000', LOGIN_LIMIT_IP: '5000', CHAT_LIMIT_SESSION_PER_MINUTE: '1000', CHAT_LIMIT_IP_PER_MINUTE: '5000', CHAT_LIMIT_BOT_PER_MINUTE: '5000' }, port, base);
  const owner = new Client(base);
  assert.equal((await owner.post('/api/auth/login', { email: 'owner@cache.test', password: 'CacheOwner-2026!' })).status, 200, 'admin login');
  const providerDefaults = await owner.get('/api/providers');
  assert.equal(providerDefaults.data.defaults.deepseek.model, 'deepseek-flash', 'new DeepSeek defaults no longer suggest the retired deepseek-chat alias');
  const provider = (await owner.post('/api/providers', { name: 'Mock Cache AI', type: 'custom', baseUrl: mock.url, apiKey: 'cache-test-provider-key', defaultModel: 'mock-cache-model' })).data.provider;
  assert.ok(provider?.id, 'error-mock');
  const settings = await owner.get('/api/settings');
  const defaultFlash = settings.data.pricing.find(row => row.modelPattern === 'deepseek-flash');
  assert.ok(defaultFlash, 'fresh DB seeds current DeepSeek Flash pricing');
  assert.deepEqual({ input: defaultFlash.inputPerMillion, cached: defaultFlash.cachedInputPerMillion, offpeakInput: defaultFlash.offpeakInputPerMillion, offpeakCached: defaultFlash.offpeakCachedInputPerMillion, output: defaultFlash.outputPerMillion, offpeakOutput: defaultFlash.offpeakOutputPerMillion }, { input: 0.30, cached: 0.006, offpeakInput: 0.15, offpeakCached: 0.003, output: 1.20, offpeakOutput: 0.60 });
  const pricing = [...settings.data.pricing, { modelPattern: 'mock-cache-model', inputPerMillion: 1, outputPerMillion: 2, cachedInputPerMillion: 0.1 }];
  assert.equal((await owner.put('/api/settings/pricing', { pricing })).status, 200);
  assert.equal((await owner.put('/api/settings/pricing', { pricing: [{ modelPattern: 'invalid-cache-price', inputPerMillion: 1, outputPerMillion: 1, cachedInputPerMillion: -1 }] })).status, 400);
  assert.equal((await owner.put('/api/settings/pricing', { pricing: [{ modelPattern: 'invalid-offpeak-price', inputPerMillion: 1, outputPerMillion: 1, offpeakInputPerMillion: 'not-a-number' }] })).status, 400);
  const created = await owner.post('/api/bots', { name: 'Cache Shop', websiteUrl: origin });
  assert.equal(created.status, 201, created.text);
  const bot = created.data.bot;
  let detail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
  const cfg = structuredClone(detail.draftConfig);
  cfg.ai.providerId = provider.id; cfg.ai.model = 'mock-cache-model'; cfg.ai.temperature = 0.2; cfg.ai.maxOutputTokens = 400; cfg.ai.contextLimit = 4; cfg.ai.timeoutMs = 5000;
  cfg.instructions.role = 'CACHE-ROLE-V1: trợ lý chính sách Cache Shop';
  cfg.instructions.scope = 'Chỉ tư vấn chính sách của Cache Shop.';
  cfg.conversation.fallbackMessage = 'CACHE-FALLBACK-MARKER: Chưa tìm thấy thông tin phù hợp cho câu hỏi này.';
  assert.equal((await owner.patch(`/api/bots/${bot.id}/config`, { config: cfg })).status, 200);
  assert.equal((await owner.post(`/api/bots/${bot.id}/publish`, { note: 'cache v1' })).status, 200);
  const source = await owner.post(`/api/bots/${bot.id}/knowledge/sources`, { type: 'faq', name: 'FAQ Cache Shop', isOfficial: true, config: { items: faqs.map(([question, answer]) => ({ question, answer })) } });
  assert.equal(source.status, 202, source.text);
  let knowledge = null;
  for (let i = 0; i < 160; i++) {
    knowledge = (await owner.get(`/api/bots/${bot.id}/knowledge`)).data;
    const latest = knowledge.jobs?.[0];
    if (latest && latest.status === 'completed' && knowledge.summary.chunkCount >= faqs.length) break;
    if (latest && latest.status === 'failed') throw new Error(`FAQ indexing failed: ${latest.error}`);
    await sleep(50);
  }
  assert.ok(knowledge?.summary?.activeGeneration, 'FAQ must be indexed before cache tests');
  detail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
  return {
    owner, base, origin, mock, bot, provider, dataDir, dbFile, server, initialConfig: detail.draftConfig,
    async writeDraft(mutate) {
      const current = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
      const draft = structuredClone(current.draftConfig); mutate(draft);
      const res = await owner.patch(`/api/bots/${bot.id}/config`, { config: draft }); assert.equal(res.status, 200, res.text);
    },
    async waitKnowledgeChange(previousGeneration) {
      for (let i = 0; i < 160; i++) {
        const k = (await owner.get(`/api/bots/${bot.id}/knowledge`)).data;
        const activeJob = k.jobs?.[0];
        if (k.summary.activeGeneration !== previousGeneration && activeJob && activeJob.status === 'completed') return k;
        if (activeJob && activeJob.status === 'failed') throw new Error(`reindex failed: ${activeJob.error}`);
        await sleep(50);
      }
      throw new Error('Knowledge generation did not change');
    }
  };
}
function readDb(file, sql, params = []) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(...params); } finally { db.close(); }
}

test('AI answer cache + prompt-cache usage: hits, history safety, isolation, invalidation, streaming and no regressions', { timeout: 180000 }, async t => {
  const Q1 = 'Chính sách giao hàng của Cache Shop là gì?';
  const Q2 = 'Có thể đổi trả sản phẩm Cache Shop trong bao lâu?';
  const Q3 = 'Hotline chăm sóc Cache Shop là số nào?';
  const faqs = [
    [Q1, 'CACHE-FAQ-Q1: Cache Shop giao hàng trong 2 ngày làm việc.'],
    [Q2, 'CACHE-FAQ-Q2: Cache Shop đổi trả trong 7 ngày.'],
    [Q3, 'CACHE-FAQ-Q3: Hotline Cache Shop là 1900 5678.']
  ];
  const f = await setupFixture({ AI_ANSWER_CACHE_TTL_SECONDS: '3600', AI_ANSWER_CACHE_MAX_ENTRIES: '100', AI_PROMPT_CACHE: 'true' }, { faqs });
  try {
    const ask = (message, visitorId, extra = {}) => publicChat(f.base, f.bot.widgetId, f.origin, { message, visitorId, stream: false, pageUrl: `${f.origin}/cache-test`, ...extra });
    let firstAnswer = '';
    let secondResult = null;
    let answerAfterPublish = '';
    await t.test('first answer populates cache; identical and whitespace/case-equivalent first turns reuse it with zero provider calls and zero token/cost; different bot and follow-up stay independent', async () => {
      const first = await ask(Q1, 'visitor_cache_first_1');
      assert.equal(first.status, 200, first.text); assert.equal(first.data.result.ok, true, first.text);
      assert.equal(first.data.result.cacheHit, false, 'first request must be a real provider call');
      assert.equal(f.mock.requests.length, 1);
      assert.equal(first.data.result.cachedInputTokens, 80, 'provider-reported cached prompt tokens should be preserved');
      assert.equal(first.data.result.inputTokens, 123); assert.equal(first.data.result.outputTokens, 45);
      assert.equal(first.data.result.reportedModel, 'mock-reported-model-v1', 'provider response model is captured separately from the configured alias');
      assert.ok(Math.abs(first.data.result.costUsd - (43 * 1 + 80 * 0.1 + 45 * 2) / 1_000_000) < 1e-12, 'cost uses cached-input rate for 80 cached tokens and normal rate for other input');
      const answer = first.data.result.answer;
      assert.ok(answer.startsWith('MOCK-CACHE-ANSWER #1'));
      assert.ok(JSON.stringify(f.mock.requests.at(-1).messages).includes('CACHE-FAQ-Q1'));
      assert.equal(f.mock.requests.at(-1).messages[0].role, 'system', 'existing OpenAI-compatible single-system message shape is unchanged');
      const rows = readDb(f.dbFile, 'SELECT * FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id]);
      assert.equal(rows.length, 1); assert.equal(rows[0].hit_count, 0); assert.equal(rows[0].input_tokens, 123); assert.equal(rows[0].output_tokens, 45); assert.equal(rows[0].answer, answer);
      firstAnswer = answer;
      const firstDetail = (await f.owner.get(`/api/conversations/${first.data.conversationId}`)).data.conversation;
      const firstAssistant = firstDetail.messages.find(message => message.role === 'assistant');
      assert.equal(firstAssistant.cacheHit, false); assert.equal(firstAssistant.cachedInputTokens, 80, 'provider prompt-cache read is persisted on the message');
      assert.equal(firstAssistant.reportedModel, 'mock-reported-model-v1');
      assert.equal(firstDetail.usage.inputTokens, 123);

      const second = await ask(Q1, 'visitor_cache_second_2');
      assert.equal(second.status, 200, second.text); assert.equal(second.data.result.ok, true);
      assert.equal(second.data.result.cacheHit, true, 'identical first-turn question must hit the answer cache');
      assert.equal(f.mock.requests.length, 1, 'cache hit must not call the AI provider');
      assert.equal(second.data.result.answer, answer);
      assert.equal(second.data.result.reportedModel, 'mock-reported-model-v1', 'cache-hit message still exposes the provider model that generated it');
      assert.equal(second.data.result.inputTokens, 0); assert.equal(second.data.result.outputTokens, 0); assert.equal(second.data.result.costUsd, 0);
      assert.equal(second.data.result.cachedInputTokens, 0); assert.ok(second.data.result.sources.length >= 1);
      assert.notEqual(second.data.conversationId, first.data.conversationId, 'each visitor still gets an independent conversation + token');
      assert.ok(second.data.token); secondResult = second.data;
      const secondDetail = (await f.owner.get(`/api/conversations/${second.data.conversationId}`)).data.conversation;
      const secondAssistant = secondDetail.messages.find(message => message.role === 'assistant');
      assert.equal(secondAssistant.content, answer); assert.equal(secondAssistant.cacheHit, true);
      assert.equal(secondAssistant.inputTokens, 0); assert.equal(secondAssistant.outputTokens, 0); assert.equal(secondAssistant.costUsd, 0);
      assert.equal(secondDetail.usage.inputTokens, 0); assert.equal(secondDetail.usage.costUsd, 0, 'answer cache hit is not usage_logs/provider call');
      const analytics = (await f.owner.get(`/api/analytics?botId=${f.bot.id}`)).data.metrics;
      assert.equal(analytics.providerCalls, 1, 'analytics providerCalls counts real provider calls only');
      assert.equal(analytics.inputTokens, 123); assert.equal(analytics.outputTokens, 45);
      const overview = await f.owner.get(`/api/bots/${f.bot.id}/ai-cache`);
      assert.equal(overview.status, 200, overview.text);
      assert.equal(overview.data.answerCacheEnabled, true); assert.equal(overview.data.ttlSeconds, 3600); assert.equal(overview.data.maxEntries, 100); assert.equal(overview.data.promptCacheEnabled, true);
      assert.equal(overview.data.entries.length, 1); assert.equal(overview.data.entries[0].question, Q1);
      assert.equal(overview.data.entries[0].hitCount, 1); assert.equal(overview.data.entries[0].model, 'mock-cache-model');
      assert.equal(overview.data.entries[0].reportedModel, 'mock-reported-model-v1');
      assert.ok(overview.data.entries[0].answerPreview.startsWith('MOCK-CACHE-ANSWER #1'));
      assert.equal(overview.data.summary.hits, 1); assert.equal(overview.data.summary.savedInputTokens, 123); assert.equal(overview.data.summary.savedOutputTokens, 45);
      assert.ok(Math.abs(overview.data.summary.savedCostUsd - first.data.result.costUsd) < 1e-12);
      assert.equal(overview.data.promptCache.cachedInputTokens, 80, 'one real provider call above reported 80 cached prompt tokens');
      const unauthorizedOverview = await fetch(`${f.base}/api/bots/${f.bot.id}/ai-cache`); assert.equal(unauthorizedOverview.status, 401);
      const logRow = readDb(f.dbFile, 'SELECT COUNT(*) AS n, COALESCE(SUM(cached_input_tokens),0) AS cached, COALESCE(SUM(cache_creation_input_tokens),0) AS created FROM usage_logs WHERE bot_id = ? AND is_playground = 0', [f.bot.id])[0];
      assert.equal(logRow.n, 1); assert.equal(logRow.cached, 80); assert.equal(logRow.created, 0);

      const variant = `  ${Q1.toLocaleUpperCase('vi').replace(/ /g, '   ')}  `;
      const normalized = await ask(variant, 'visitor_cache_space_3');
      assert.equal(normalized.data.result.cacheHit, true, 'case/trailing/internal whitespace difference still hits; Vietnamese diacritics are preserved');
      assert.equal(normalized.data.result.answer, answer); assert.equal(f.mock.requests.length, 1);
      assert.equal(readDb(f.dbFile, 'SELECT hit_count FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id])[0].hit_count, 2);
      // Same question as a second turn in an existing conversation must NOT be answered with the first-turn cached answer.
      const followUp = await ask(Q1, 'visitor_cache_second_2', { conversationId: second.data.conversationId, token: second.data.token });
      assert.equal(followUp.status, 200); assert.equal(followUp.data.result.ok, true);
      assert.equal(followUp.data.result.cacheHit, false, 'history-dependent follow-up bypasses answer cache');
      assert.equal(f.mock.requests.length, 2, 'follow-up calls provider with conversation history');
      assert.notEqual(followUp.data.result.answer, answer);
      assert.ok(f.mock.requests.at(-1).messages.length >= 4, 'provider received system + history + new question');
      const afterFollowUp = await f.owner.get(`/api/bots/${f.bot.id}/ai-cache`);
      assert.equal(afterFollowUp.data.promptCache.cachedInputTokens, 160, 'follow-up provider call adds its 80 cached prompt tokens; the two answer-cache hits add none');
      assert.equal(afterFollowUp.data.entries[0].hitCount, 2, 'two cached answers served from the single entry');
    });

    await t.test('streaming SSE supports answer-cache hits (single delta/done, zero tokens) and passes provider cached-token usage through', async () => {
      const first = await publicChat(f.base, f.bot.widgetId, f.origin, { message: Q2, visitorId: 'visitor_cache_stream_1', pageUrl: `${f.origin}/cache-test`, stream: true });
      assert.equal(first.status, 200); assert.match(first.headers.get('content-type') || '', /text\/event-stream/);
      let events = parseSse(first.text);
      assert.equal(events[0].event, 'start'); assert.ok(events.some(event => event.event === 'delta' && event.data.text.length > 0));
      const firstDone = events.find(event => event.event === 'done');
      assert.ok(firstDone); assert.equal(firstDone.data.cacheHit, false); assert.equal(firstDone.data.usage.cachedInputTokens, 80);
      assert.equal(firstDone.data.usage.reportedModel, 'mock-reported-model-v1');
      const streamedAnswer = events.filter(event => event.event === 'delta').map(event => event.data.text).join('');
      assert.ok(streamedAnswer.startsWith('MOCK-CACHE-ANSWER')); assert.equal(f.mock.requests.length, 3);
      assert.ok(f.mock.requests.at(-1).stream === true && f.mock.requests.at(-1).stream_options?.include_usage === true);
      const streamConversation = events[0].data.conversationId, streamToken = events[0].data.token;
      const streamDetail = (await f.owner.get(`/api/conversations/${streamConversation}`)).data.conversation;
      assert.equal(streamDetail.messages.find(message => message.role === 'assistant').cachedInputTokens, 80);

      const hit = await publicChat(f.base, f.bot.widgetId, f.origin, { message: Q2, visitorId: 'visitor_cache_stream_2', pageUrl: `${f.origin}/cache-test`, stream: true });
      events = parseSse(hit.text);
      const start = events.find(event => event.event === 'start'); const done = events.find(event => event.event === 'done');
      assert.ok(start?.data.conversationId && start.data.token && done?.data.messageId, 'cached stream still issues encrypted conversation token and persisted message');
      assert.equal(done.data.cacheHit, true); assert.equal(done.data.usage.inputTokens, 0); assert.equal(done.data.usage.outputTokens, 0); assert.equal(done.data.usage.costUsd, 0);
      assert.equal(done.data.usage.cachedInputTokens, 0); assert.equal(events.filter(event => event.event === 'error').length, 0);
      assert.equal(events.filter(event => event.event === 'delta').map(event => event.data.text).join(''), streamedAnswer);
      assert.equal(f.mock.requests.length, 3, 'cached streaming reply performs no provider call');
      const history = await fetch(`${f.base}/api/public/widget/${f.bot.widgetId}/conversations/${start.data.conversationId}?token=${encodeURIComponent(start.data.token)}&visitorId=visitor_cache_stream_2`, { headers: { origin: f.origin } });
      assert.equal(history.status, 200);
      const hist = await history.json();
      assert.equal(hist.messages.filter(message => message.role === 'assistant').length, 1);
      assert.equal(hist.messages.find(message => message.role === 'assistant').content, streamedAnswer);
      assert.ok(streamConversation && streamToken);
    });

    await t.test('Playground bypasses answer cache and does not pollute it', async () => {
      const calls = f.mock.requests.length;
      const play = await f.owner.post(`/api/bots/${f.bot.id}/playground/chat`, { message: Q1 });
      assert.equal(play.status, 200, play.text); assert.equal(play.data.result.ok, true);
      assert.equal(play.data.result.cacheHit, false, 'Playground must always exercise the draft/provider');
      assert.equal(f.mock.requests.length, calls + 1);
      assert.ok(play.data.result.answer.startsWith('MOCK-CACHE-ANSWER'));
      assert.notEqual(play.data.result.answer, firstAnswer, 'Playground result is not the cached first-turn answer');
      const callsAfterPlay = f.mock.requests.length;
      const publicAgain = await ask(Q1, 'visitor_cache_after_playground_1');
      assert.equal(publicAgain.data.result.cacheHit, true); assert.equal(publicAgain.data.result.answer, firstAnswer);
      assert.equal(f.mock.requests.length, callsAfterPlay);
    });

    await t.test('editing draft without publish preserves cache; publishing invalidates by version; repeated new-version first turn caches again', async () => {
      const calls = f.mock.requests.length;
      await f.writeDraft(draft => { draft.instructions.role = `${draft.instructions.role} DRAFT-CACHE-EDIT`; });
      const draftOnly = await ask(Q1, 'visitor_cache_draft_only_1');
      assert.equal(draftOnly.data.result.cacheHit, true, 'draft-only edit does not affect published widget or cache key');
      assert.equal(draftOnly.data.result.answer, firstAnswer); assert.equal(f.mock.requests.length, calls);
      const published = await f.owner.post(`/api/bots/${f.bot.id}/publish`, { note: 'cache v2' });
      assert.equal(published.status, 200, published.text); assert.equal(published.data.version, 2);
      const v2 = await ask(Q1, 'visitor_cache_v2_first_1');
      assert.equal(v2.data.result.cacheHit, false, 'publish/version bump invalidates usable answer cache');
      assert.equal(f.mock.requests.length, calls + 1);
      assert.ok(JSON.stringify(f.mock.requests.at(-1).messages).includes('DRAFT-CACHE-EDIT'));
      assert.notEqual(v2.data.result.answer, firstAnswer);
      answerAfterPublish = v2.data.result.answer;
      const v2Hit = await ask(Q1, 'visitor_cache_v2_second_2');
      assert.equal(v2Hit.data.result.cacheHit, true); assert.equal(v2Hit.data.result.answer, answerAfterPublish);
      assert.equal(f.mock.requests.length, calls + 1);
    });

    await t.test('new Knowledge generation invalidates old answers; fresh answer from new generation caches again', async () => {
      const calls = f.mock.requests.length;
      const beforeKnowledge = (await f.owner.get(`/api/bots/${f.bot.id}/knowledge`)).data;
      const newSource = await f.owner.post(`/api/bots/${f.bot.id}/knowledge/sources`, { type: 'faq', name: 'FAQ Cache Shop v2', isOfficial: true, config: { items: [{ question: Q1, answer: 'CACHE-FAQ-Q1-V2: Cache Shop giao hàng trong 1 ngày.' }] } });
      assert.equal(newSource.status, 202, newSource.text);
      const updated = await f.waitKnowledgeChange(beforeKnowledge.summary.activeGeneration);
      assert.notEqual(updated.summary.activeGeneration, beforeKnowledge.summary.activeGeneration);
      const afterKb = await ask(Q1, 'visitor_cache_kb_first_1');
      assert.equal(afterKb.data.result.cacheHit, false, 'new knowledge generation invalidates answer cache');
      assert.equal(f.mock.requests.length, calls + 1);
      assert.ok(JSON.stringify(f.mock.requests.at(-1).messages).includes('CACHE-FAQ-Q1-V2'));
      assert.equal(afterKb.data.result.answer, f.mock.requests.length ? `MOCK-CACHE-ANSWER #${f.mock.sequence} cho: ${Q1}` : '');
      const repeat = await ask(Q1, 'visitor_cache_kb_second_2');
      assert.equal(repeat.data.result.cacheHit, true); assert.equal(repeat.data.result.answer, afterKb.data.result.answer);
      assert.equal(f.mock.requests.length, calls + 1);
    });

    await t.test('provider failures and model-returned fallback answers are never cached; the next attempt still reaches the provider', async () => {
      const calls = f.mock.requests.length;
      f.mock.forceAnswer = f.initialConfig.conversation.fallbackMessage;
      const fallback = await ask(Q3, 'visitor_cache_fallback_1');
      assert.equal(fallback.status, 200, fallback.text); assert.equal(fallback.data.result.ok, true);
      assert.equal(fallback.data.result.unanswered, true); assert.equal(fallback.data.result.cacheHit, false);
      assert.equal(f.mock.requests.length, calls + 1);
      f.mock.forceAnswer = ''; f.mock.mode = 'fail';
      const failed = await ask(Q3, 'visitor_cache_failure_2');
      assert.equal(failed.status, 200, failed.text); assert.equal(failed.data.result.ok, false); assert.equal(failed.data.result.cacheHit, false);
      assert.equal(f.mock.requests.length, calls + 2);
      f.mock.mode = 'ok';
      const success = await ask(Q3, 'visitor_cache_success_3');
      assert.equal(success.data.result.ok, true, 'fallback and provider failure must leave no poisoned cache entry');
      assert.equal(success.data.result.cacheHit, false); assert.equal(f.mock.requests.length, calls + 3);
      assert.ok(success.data.result.answer.startsWith('MOCK-CACHE-ANSWER'));
      const repeated = await ask(Q3, 'visitor_cache_success_4');
      assert.equal(repeated.data.result.cacheHit, true); assert.equal(repeated.data.result.answer, success.data.result.answer);
      assert.equal(f.mock.requests.length, calls + 3);
      const totals = readDb(f.dbFile, 'SELECT COUNT(*) AS n, COALESCE(SUM(hit_count),0) AS hits FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id]);
      assert.ok(totals[0].hits >= 7, 'answer cache hit counter records serving without provider calls');
      // All cache rows belong to this single bot; cache table contains no raw question text.
      const cachedRows = readDb(f.dbFile, 'SELECT * FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id]);
      assert.ok(cachedRows.every(row => !JSON.stringify(row).includes('visitor_cache_')), 'cache rows contain no visitor IDs or conversation data');
    });
  } finally {
    await stopServer(f.server.child); await f.mock.close(); await fs.rm(f.dataDir, { recursive: true, force: true });
  }
});

test('AI answer cache bounds growth per bot, honors expiry, and can be disabled with TTL=0', { timeout: 180000 }, async t => {
  const faqs = [
    ['Chính sách giao hàng của Cache Shop Bound là gì?', 'BOUND-Q1: giao hàng trong 2 ngày.'],
    ['Chính sách đổi trả của Cache Shop Bound là bao lâu?', 'BOUND-Q2: đổi trả trong 7 ngày.'],
    ['Cửa hàng Cache Shop Bound mở cửa mấy giờ?', 'BOUND-Q3: mở cửa từ 8 giờ sáng.']
  ];
  const f = await setupFixture({ AI_ANSWER_CACHE_TTL_SECONDS: '600', AI_ANSWER_CACHE_MAX_ENTRIES: '2' }, { faqs });
  try {
    const ask = (message, visitorId) => publicChat(f.base, f.bot.widgetId, f.origin, { message, visitorId, stream: false });
    const answers = [];
    for (let index = 0; index < faqs.length; index++) {
      const response = await ask(faqs[index][0], `visitor_bound_initial_${index + 1}`);
      assert.equal(response.data.result.ok, true, response.text);
      assert.equal(response.data.result.cacheHit, false);
      answers.push(response.data.result.answer);
      await sleep(12);
    }
    assert.equal(f.mock.requests.length, 3);
    let rows = readDb(f.dbFile, 'SELECT cache_key, answer, hit_count, last_hit_at, expires_at FROM ai_answer_cache WHERE bot_id = ? ORDER BY created_at', [f.bot.id]);
    assert.equal(rows.length, 2, 'per-bot max entries is enforced (2)');
    assert.ok(!rows.some(row => row.answer === answers[0]), 'least-recently-used oldest entry (Q1) is evicted after inserting Q3');
    assert.ok(rows.some(row => row.answer === answers[1])); assert.ok(rows.some(row => row.answer === answers[2]));
    assert.ok(rows.every(row => new Date(row.expires_at).getTime() > Date.now()));

    const q3Hit = await ask(faqs[2][0], 'visitor_bound_q3_hit');
    assert.equal(q3Hit.data.result.cacheHit, true); assert.equal(q3Hit.data.result.answer, answers[2]);
    assert.equal(f.mock.requests.length, 3, 'hit does not call provider even while cache is at max entries');
    rows = readDb(f.dbFile, 'SELECT answer, hit_count FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id]);
    assert.equal(rows.find(row => row.answer === answers[2]).hit_count, 1);
    assert.equal(rows.length, 2, 'hits do not grow cache beyond max entries');

    // Expire rows directly in SQLite: a cache read must treat expired rows as missing and refill.
    const writable = new DatabaseSync(f.dbFile); writable.exec('PRAGMA busy_timeout = 5000');
    try { writable.prepare('UPDATE ai_answer_cache SET expires_at = ? WHERE bot_id = ?').run('2000-01-01T00:00:00.000Z', f.bot.id); } finally { writable.close(); }
    const afterExpiry = await ask(faqs[1][0], 'visitor_bound_after_expiry_1');
    assert.equal(afterExpiry.data.result.ok, true, afterExpiry.text); assert.equal(afterExpiry.data.result.cacheHit, false, 'expired answer is not served');
    assert.equal(f.mock.requests.length, 4); assert.notEqual(afterExpiry.data.result.answer, answers[1]);
    rows = readDb(f.dbFile, 'SELECT answer, expires_at FROM ai_answer_cache WHERE bot_id = ?', [f.bot.id]);
    assert.equal(rows.length, 1, 'expired rows for this bot are removed on refill; per-bot bound remains');
    assert.ok(new Date(rows[0].expires_at).getTime() > Date.now());
    const refilledHit = await ask(faqs[1][0], 'visitor_bound_after_expiry_2');
    assert.equal(refilledHit.data.result.cacheHit, true); assert.equal(refilledHit.data.result.answer, afterExpiry.data.result.answer);
    assert.equal(f.mock.requests.length, 4);
  } finally {
    await stopServer(f.server.child); await f.mock.close(); await fs.rm(f.dataDir, { recursive: true, force: true });
  }

  // Kill switch: TTL=0 keeps all existing chat behavior but never reads or writes answer cache.
  const disabledFaq = [['Chính sách giao hàng của Cache Shop Off là gì?', 'OFF-Q1: giao hàng trong 2 ngày.']];
  const off = await setupFixture({ AI_ANSWER_CACHE_TTL_SECONDS: '0', AI_ANSWER_CACHE_MAX_ENTRIES: '50' }, { faqs: disabledFaq });
  try {
    for (let index = 0; index < 2; index++) {
      const response = await publicChat(off.base, off.bot.widgetId, off.origin, { message: disabledFaq[0][0], visitorId: `visitor_disabled_${index + 1}`, stream: false });
      assert.equal(response.data.result.ok, true, response.text);
      assert.equal(response.data.result.cacheHit, false, 'TTL=0 disables answer-cache hits');
    }
    assert.equal(off.mock.requests.length, 2, 'TTL=0 calls provider for both first-turn requests as before');
    assert.equal(readDb(off.dbFile, 'SELECT COUNT(*) AS n FROM ai_answer_cache')[0].n, 0, 'TTL=0 never writes answer cache');
  } finally {
    await stopServer(off.server.child); await off.mock.close(); await fs.rm(off.dataDir, { recursive: true, force: true });
  }
});
