import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepSeekPeak, findPricingRow, costFromPricing } from '../server/pricing.js';

const flash = {
  modelPattern: 'deepseek-flash', inputPerMillion: 0.30, outputPerMillion: 1.20,
  cachedInputPerMillion: 0.006, offpeakInputPerMillion: 0.15,
  offpeakCachedInputPerMillion: 0.003, offpeakOutputPerMillion: 0.60
};
const pro = {
  modelPattern: 'deepseek-v4-pro', inputPerMillion: 1.32, outputPerMillion: 3.96,
  cachedInputPerMillion: 0.044, offpeakInputPerMillion: 0.66,
  offpeakCachedInputPerMillion: 0.022, offpeakOutputPerMillion: 1.98
};

test('DeepSeek peak schedule uses UTC Mon-Fri 01:00-04:00 and 06:00-10:00, weekends off-peak', () => {
  assert.equal(new Date('2026-12-21T01:00:00Z').getUTCDay(), 1, 'fixture is a Monday');
  for (const time of ['2026-12-21T01:00:00Z', '2026-12-21T03:59:59Z', '2026-12-21T06:00:00Z', '2026-12-18T09:59:59Z']) assert.equal(isDeepSeekPeak(time), true, time);
  for (const time of ['2026-12-21T00:59:59Z', '2026-12-21T04:00:00Z', '2026-12-21T05:00:00Z', '2026-12-21T10:00:00Z', '2026-12-21T12:26:00Z', '2026-12-19T02:00:00Z', '2026-12-20T07:00:00Z']) assert.equal(isDeepSeekPeak(time), false, time);
});

test('DeepSeek V4.1 Flash screenshot prices: cache miss/hit input, output, peak and half-price off-peak', () => {
  const atPeak = '2026-12-21T02:00:00Z';
  const atOffPeak = '2026-12-21T12:26:00Z';
  const tokens = { inputTokens: 1_000_000, cachedInputTokens: 300_000, outputTokens: 100_000 };
  const peak = costFromPricing(flash, { model: 'deepseek-flash', at: atPeak, ...tokens });
  const offpeak = costFromPricing(flash, { model: 'deepseek-flash', at: atOffPeak, ...tokens });
  assert.ok(Math.abs(peak - 0.3318) < 1e-12, '700k*$0.30 + 300k*$0.006 + 100k*$1.20 per 1M');
  assert.ok(Math.abs(offpeak - 0.1659) < 1e-12, 'off-peak is exactly half of these published rates');
  assert.ok(Math.abs(costFromPricing(flash, { model: 'deepseek-flash', at: atOffPeak, inputTokens: 8633, cachedInputTokens: 0, outputTokens: 76 }) - 0.00134055) < 1e-12, 'screenshot 8633 in / 76 out uses off-peak cache-miss price, not old $0.0024');
  assert.ok(Math.abs(costFromPricing(flash, { model: 'deepseek-flash', at: atOffPeak, inputTokens: 8633, cachedInputTokens: 5000, outputTokens: 76 }) - 0.00060555) < 1e-12, 'cache-hit input is billed at $0.003 / 1M');
  assert.ok(Math.abs(costFromPricing(flash, { model: 'deepseek-flash', at: atOffPeak, inputTokens: 8633, cachedInputTokens: 99999, outputTokens: 0 }) - 8633 * 0.003 / 1_000_000) < 1e-12, 'cached count is clamped to total input');
});

test('DeepSeek V4 Pro and providers without off-peak/cache fields do not get invented discounts', () => {
  const tokens = { model: 'deepseek-v4-pro', inputTokens: 1_000_000, cachedInputTokens: 300_000, outputTokens: 100_000 };
  assert.ok(Math.abs(costFromPricing(pro, { ...tokens, at: '2026-12-21T02:00:00Z' }) - 1.3332) < 1e-12);
  assert.ok(Math.abs(costFromPricing(pro, { ...tokens, at: '2026-12-21T12:00:00Z' }) - 0.6666) < 1e-12);
  const plain = { modelPattern: 'gpt-4o-mini', inputPerMillion: 0.15, outputPerMillion: 0.60 };
  assert.ok(Math.abs(costFromPricing(plain, { model: 'gpt-4o-mini', at: '2026-12-21T12:00:00Z', inputTokens: 1000, cachedInputTokens: 500, outputTokens: 100 }) - (1000 * 0.15 + 100 * 0.60) / 1_000_000) < 1e-12, 'no cached price => normal input; no off-peak => same anytime');
});

test('Longest prefix/exact model wins and documented legacy DeepSeek names resolve to Flash when not separately priced', () => {
  const rows = [flash, pro, { modelPattern: 'deepseek-flash-pinned', inputPerMillion: 99, outputPerMillion: 99 }];
  assert.equal(findPricingRow(rows, 'deepseek-flash'), flash);
  assert.equal(findPricingRow(rows, 'deepseek-flash-pinned-123'), rows[2], 'longer prefix overrides generic prefix');
  assert.equal(findPricingRow(rows, 'deepseek-v4-pro'), pro);
  for (const legacy of ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']) assert.equal(findPricingRow(rows, legacy), flash, legacy);

  const aliasRow = { modelPattern: 'deepseek-chat', inputPerMillion: 0.27, outputPerMillion: 1.10 };
  assert.equal(findPricingRow([flash, aliasRow], 'deepseek-chat'), aliasRow, 'an explicitly priced legacy row still wins for admin editing/backfill');
});
