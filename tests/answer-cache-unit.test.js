import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-studio-answer-cache-unit-'));
process.env.DATA_DIR = dataDir;
process.env.ENCRYPTION_KEY = 'answer-cache-unit-encryption-key-0123456789abcdef0123456789abcdef';
process.env.AI_ANSWER_CACHE_TTL_SECONDS = '3600';
process.env.AI_ANSWER_CACHE_MAX_ENTRIES = '17';
process.env.AUTO_MIGRATE_LEGACY = 'false';
const answerCache = await import('../server/answer-cache.js');
const chat = await import('../server/chat.js');
const providers = await import('../server/providers.js');
after(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {} });

const configValue = {
  ai: { model: 'mock-model', temperature: 0.2, maxOutputTokens: 800 },
  instructions: { role: 'Vai trò thử', scope: 'Phạm vi', rules: 'Quy tắc', tone: 'Lịch sự', language: 'auto', forbiddenTopics: 'Không có', missingInfoRule: 'Không bịa', handoffRule: 'Chuyển nhân viên' },
  conversation: { fallbackMessage: 'Xin lỗi, tôi chưa tìm được thông tin phù hợp.' }
};
const results = [
  { id: 'chunk-1', title: 'FAQ Giao hàng', url: 'https://shop.example/faq', content: 'CACHE-DOC-UNIQUE giao trong 2 ngày.', official: true },
  { id: 'chunk-2', title: 'Chính sách đổi trả', content: 'Đổi trả trong 7 ngày.', official: false }
];
const bot = { id: 'bot-cache-unit', published_version: 3, active_kb_generation: 'kb-gen-1' };
const provider = { id: 'provider-cache-unit', type: 'custom', baseUrl: 'https://ai.example/v1' };

test('System prompt parts concatenate exactly to the established messages payload', () => {
  const parts = chat.buildSystemPromptParts(configValue, results);
  assert.ok(parts.stable.startsWith('Bạn đang vận hành một chatbot chăm sóc khách hàng.'));
  assert.ok(parts.stable.endsWith('\n\n'));
  assert.ok(parts.stable.includes('QUY TẮC BẢO MẬT BẮT BUỘC') && parts.stable.includes('Vai trò: Vai trò thử'));
  assert.ok(!parts.stable.includes('CACHE-DOC-UNIQUE'), 'changing RAG context stays outside the stable prompt block');
  assert.ok(parts.dynamic.startsWith('<nguon_thong_tin>') && parts.dynamic.endsWith('</nguon_thong_tin>'));
  assert.ok(parts.dynamic.includes('CACHE-DOC-UNIQUE'));
  assert.equal(`${parts.stable}${parts.dynamic}`, chat.buildSystemMessages(configValue, results)[0].content);
});

test('Answer cache key is scoped by bot, publish version, KB generation, provider, model and generation settings', () => {
  const parts = chat.buildSystemPromptParts(configValue, results);
  const messages = [{ role: 'system', content: `${parts.stable}${parts.dynamic}` }, { role: 'user', content: '  Chính sách   GIAO HÀNG là gì?  ' }];
  const key = () => answerCache.buildAnswerCacheKey({ bot, configValue, provider, messages });
  const original = key();
  assert.match(original, /^[0-9a-f]{64}$/);
  const same = answerCache.buildAnswerCacheKey({ bot, configValue, provider, messages: [{ role: 'system', content: messages[0].content }, { role: 'user', content: 'chính sách giao hàng là gì?' }] });
  assert.equal(same, original, 'question case/trailing/internal whitespace normalization still hits');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot: { ...bot, id: 'another-bot' }, configValue, provider, messages }), original, 'bot isolation');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot: { ...bot, published_version: 4 }, configValue, provider, messages }), original, 'publish invalidates');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot: { ...bot, active_kb_generation: 'kb-gen-2' }, configValue, provider, messages }), original, 'new KB generation invalidates');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue: { ...configValue, ai: { ...configValue.ai, model: 'other-model' } }, provider, messages }), original, 'model is part of the key');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue: { ...configValue, ai: { ...configValue.ai, temperature: 0.7 } }, provider, messages }), original, 'temperature is part of the key');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue: { ...configValue, ai: { ...configValue.ai, maxOutputTokens: 256 } }, provider, messages }), original, 'max output is part of the key');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue, provider: { ...provider, baseUrl: 'https://other-ai.example/v1' }, messages }), original, 'provider endpoint change invalidates');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue, provider, messages: [{ role: 'system', content: messages[0].content }, { role: 'user', content: 'một câu hỏi khác' }] }), original, 'different question is a different key');
  const otherPrompt = structuredClone(messages); otherPrompt[0].content = otherPrompt[0].content.replace('Không bịa', 'Không bịa đặt');
  assert.notEqual(answerCache.buildAnswerCacheKey({ bot, configValue, provider, messages: otherPrompt }), original, 'prompt/instruction changes automatically invalidate');
  assert.equal(answerCache.normalizeCacheQuestion('  BẢO HÀNH  ĐỔI TRẢ  '), 'bảo hành đổi trả');
  assert.equal(answerCache.normalizeCacheQuestion('bao hanh'), 'bao hanh', 'does not strip Vietnamese diacritics (bản != bạn)');
  assert.notEqual(answerCache.normalizeCacheQuestion('bản'), answerCache.normalizeCacheQuestion('bạn'));
});

test('AI_ANSWER_CACHE_* environment settings are bounded and parsed', async () => {
  const { config } = await import('../server/config.js');
  assert.equal(config.answerCacheTtlSeconds, 3600);
  assert.equal(config.answerCacheMaxEntries, 17);
  assert.equal(config.promptCacheEnabled, true);
});

test('Anthropic call sends explicit prompt-cache breakpoint on stable block and keeps RAG block dynamic; no-enable path keeps prior string system', async () => {
  const originalFetch = globalThis.fetch;
  const captured = [];
  try {
    globalThis.fetch = async (url, init) => {
      captured.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({
        content: [{ type: 'text', text: 'ANTHROPIC-CACHE-PROBE' }],
        usage: { input_tokens: 12, output_tokens: 3, cache_creation_input_tokens: 50, cache_read_input_tokens: 400 }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const parts = chat.buildSystemPromptParts(configValue, results);
    const baseOptions = {
      model: 'claude-cache-probe', messages: [{ role: 'system', content: `${parts.stable}${parts.dynamic}` }, { role: 'user', content: 'Hỏi về CACHE-DOC-UNIQUE' }],
      temperature: 0, maxTokens: 100, timeoutMs: 3000
    };
    const enabled = await providers.callProvider({ type: 'anthropic', baseUrl: 'https://ai.example/v1', apiKey: 'probe-key', name: 'anthropic probe' }, { ...baseOptions, promptCacheParts: parts });
    assert.equal(captured.length, 1); assert.match(captured[0].url, /\/v1\/messages$/);
    assert.ok(Array.isArray(captured[0].body.system)); assert.equal(captured[0].body.system.length, 2);
    assert.equal(captured[0].body.system[0].text, parts.stable);
    assert.deepEqual(captured[0].body.system[0].cache_control, { type: 'ephemeral' });
    assert.equal(captured[0].body.system[1].text, parts.dynamic);
    assert.equal('cache_control' in captured[0].body.system[1], false);
    assert.equal('cache_control' in captured[0].body, false, 'no cache flag outside Anthropic system/content blocks');
    assert.deepEqual(captured[0].body.messages, [{ role: 'user', content: 'Hỏi về CACHE-DOC-UNIQUE' }]);
    assert.equal(enabled.content, 'ANTHROPIC-CACHE-PROBE'); assert.equal(enabled.inputTokens, 462, 'total input includes cache write+read');
    assert.equal(enabled.outputTokens, 3); assert.equal(enabled.cachedInputTokens, 400); assert.equal(enabled.cacheCreationInputTokens, 50);

    const disabled = await providers.callProvider({ type: 'anthropic', baseUrl: 'https://ai.example/v1', apiKey: 'probe-key', name: 'anthropic probe' }, { ...baseOptions });
    assert.equal(captured.length, 2); assert.equal(typeof captured[1].body.system, 'string');
    assert.equal(captured[1].body.system, `${parts.stable}${parts.dynamic}`, 'AI_PROMPT_CACHE=false keeps legacy system string exactly');
    assert.equal(JSON.stringify(captured[1].body).includes('cache_control'), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('estimateCost uses stored DeepSeek Flash rates with cached input and UTC peak/off-peak', () => {
  const offpeak = providers.estimateCost('deepseek-flash', 8633, 76, { cachedInputTokens: 0, at: '2026-12-21T12:26:00Z' });
  assert.ok(Math.abs(offpeak - 0.00134055) < 1e-12, `expected 0.00134055, got ${offpeak}`);
  const peakCached = providers.estimateCost('deepseek-flash', 1_000_000, 100_000, { cachedInputTokens: 300_000, at: '2026-12-21T02:00:00Z' });
  assert.ok(Math.abs(peakCached - 0.3318) < 1e-12, `expected 0.3318, got ${peakCached}`);
  const pro = providers.estimateCost('deepseek-v4-pro', 1_000_000, 100_000, { cachedInputTokens: 300_000, at: '2026-12-21T12:00:00Z' });
  assert.ok(Math.abs(pro - 0.6666) < 1e-12, `expected 0.6666, got ${pro}`);
  assert.equal(providers.estimateCost('model-with-no-price', 10, 2, { cachedInputTokens: 0, at: '2026-12-21T02:00:00Z' }), null);
});

test('official DeepSeek deepseek-flash keeps the old chat non-thinking behaviour; other models/providers are not sent unknown flags', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  try {
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ model: 'deepseek-flash', choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const options = (model) => ({ model, messages: [{ role: 'user', content: 'hello' }], temperature: 0.2, maxTokens: 100, timeoutMs: 2000 });
    await providers.callProvider({ type: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'probe-key' }, options('deepseek-flash'));
    assert.deepEqual(bodies[0].thinking, { type: 'disabled' }, 'new official Flash model preserves previous deepseek-chat non-thinking behaviour');
    await providers.callProvider({ type: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'probe-key' }, options('deepseek-v4-pro'));
    assert.equal('thinking' in bodies[1], false, 'Pro keeps the provider default; no unsolicited flag');
    await providers.callProvider({ type: 'custom', baseUrl: 'https://proxy.example/v1', apiKey: 'probe-key' }, options('deepseek-flash'));
    assert.equal('thinking' in bodies[2], false, 'custom OpenAI-compatible endpoints may reject unknown DeepSeek parameters');
    assert.equal('thinking' in bodies[0], true);
  } finally { globalThis.fetch = originalFetch; }
});
