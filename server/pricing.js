// Pure cost calculation shared by callers, settings validation and one-time repair.
// Prices are USD per 1M tokens. Null optional prices mean "use the normal rate".

const LEGACY_DEEPSEEK_PRICING_ALIASES = Object.freeze({
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash'
});

export function isDeepSeekPeak(at = new Date()) {
  const date = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(date.getTime())) return false;
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const hour = date.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

function matchingRows(rows, key) {
  return (Array.isArray(rows) ? rows : [])
    .filter(row => {
      const pattern = String(row?.modelPattern || '').trim().toLowerCase();
      return pattern && (key === pattern || key.startsWith(pattern));
    })
    .sort((a, b) => b.modelPattern.length - a.modelPattern.length);
}

export function findPricingRow(rows, model) {
  const key = String(model || '').trim().toLowerCase();
  if (!key) return null;
  const direct = matchingRows(rows, key);
  if (direct.length) return direct[0];
  const alias = LEGACY_DEEPSEEK_PRICING_ALIASES[key];
  if (!alias) return null;
  return matchingRows(rows, alias)[0] || null;
}

function priceOrFallback(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function hasOffpeakPricing(price) {
  return [price?.offpeakInputPerMillion, price?.offpeakCachedInputPerMillion, price?.offpeakOutputPerMillion]
    .some(value => value !== null && value !== undefined);
}

export function costFromPricing(price, { model = '', inputTokens, outputTokens, cachedInputTokens = 0, at = new Date() } = {}) {
  if (!price || (!Number.isFinite(inputTokens) && !Number.isFinite(outputTokens))) return null;
  const totalInput = Math.max(0, Number(inputTokens) || 0);
  const cached = Math.min(totalInput, Math.max(0, Number(cachedInputTokens) || 0));
  const deepseekOffpeak = String(model || '').toLowerCase().startsWith('deepseek') && hasOffpeakPricing(price) && !isDeepSeekPeak(at);
  const inputRate = deepseekOffpeak
    ? priceOrFallback(price.offpeakInputPerMillion, price.inputPerMillion)
    : price.inputPerMillion;
  const cachedRate = deepseekOffpeak
    ? (price.offpeakCachedInputPerMillion ?? price.cachedInputPerMillion ?? price.offpeakInputPerMillion ?? price.inputPerMillion)
    : (price.cachedInputPerMillion ?? price.inputPerMillion);
  const outputRate = deepseekOffpeak
    ? priceOrFallback(price.offpeakOutputPerMillion, price.outputPerMillion)
    : price.outputPerMillion;
  return ((totalInput - cached) * inputRate + cached * cachedRate + (Number(outputTokens) || 0) * outputRate) / 1_000_000;
}
