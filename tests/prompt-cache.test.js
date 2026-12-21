import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeOpenAiUsage, normalizeAnthropicUsage, normalizeProviderUsage, anthropicPromptCacheSystem
} from '../server/prompt-cache.js';

test('OpenAI-compatible / DeepSeek usage normalization reads cached tokens without miscounting input', () => {
  assert.deepEqual(normalizeOpenAiUsage({ prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 700 } }), {
    inputTokens: 1000, outputTokens: 50, cachedInputTokens: 700, cacheCreationInputTokens: 0
  });
  assert.deepEqual(normalizeOpenAiUsage({ prompt_tokens: 420, completion_tokens: 80, prompt_cache_hit_tokens: 300, prompt_cache_miss_tokens: 120 }), {
    inputTokens: 420, outputTokens: 80, cachedInputTokens: 300, cacheCreationInputTokens: 0
  });
  assert.deepEqual(normalizeOpenAiUsage({ input_tokens: 90, output_tokens: 12, cached_tokens: 40 }), {
    inputTokens: 90, outputTokens: 12, cachedInputTokens: 40, cacheCreationInputTokens: 0
  });
  assert.equal(normalizeOpenAiUsage({ prompt_tokens: 30, prompt_tokens_details: { cached_tokens: 100 } }).cachedInputTokens, 30, 'cached tokens never exceed total input');
  assert.deepEqual(normalizeOpenAiUsage(null), { inputTokens: null, outputTokens: null, cachedInputTokens: 0, cacheCreationInputTokens: 0 });
  assert.equal(normalizeProviderUsage('deepseek', { prompt_tokens: 10, prompt_cache_hit_tokens: 4 }).cachedInputTokens, 4);
  assert.equal(normalizeProviderUsage('anthropic', { input_tokens: 10 }).cachedInputTokens, 0);
});

test('Anthropic usage adds cache read/write tokens into total input for budget accounting', () => {
  assert.deepEqual(normalizeAnthropicUsage({ input_tokens: 80, output_tokens: 40, cache_creation_input_tokens: 200, cache_read_input_tokens: 800 }), {
    inputTokens: 1080, outputTokens: 40, cachedInputTokens: 800, cacheCreationInputTokens: 200
  });
  assert.deepEqual(normalizeAnthropicUsage({ input_tokens: 55, output_tokens: 9 }), {
    inputTokens: 55, outputTokens: 9, cachedInputTokens: 0, cacheCreationInputTokens: 0
  });
  assert.deepEqual(normalizeAnthropicUsage(null), { inputTokens: null, outputTokens: null, cachedInputTokens: 0, cacheCreationInputTokens: 0 });
});

test('Anthropic prompt caching marks only the stable system block as ephemeral', () => {
  const parts = { stable: 'QUY TẮC ỔN ĐỊNH\n\n', dynamic: '<nguon_thong_tin>context</nguon_thong_tin>' };
  const blocks = anthropicPromptCacheSystem(parts);
  assert.ok(Array.isArray(blocks)); assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'text'); assert.equal(blocks[0].text, parts.stable);
  assert.deepEqual(blocks[0].cache_control, { type: 'ephemeral' });
  assert.equal(blocks[1].text, parts.dynamic); assert.equal('cache_control' in blocks[1], false, 'changing RAG context is not inside the cache breakpoint');
  assert.equal('cache_control' in parts, false, 'pure helper never mutates prompt parts');
  assert.equal(anthropicPromptCacheSystem(null), null);
  assert.equal(anthropicPromptCacheSystem({ stable: 'only' }), null);
});
