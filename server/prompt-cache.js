// Chuẩn hóa token usage báo về từ các provider và dựng block prompt cache cho Anthropic.
// Module thuần, không đọc DB / không chứa API key để dễ test.

const finiteNumber = value => typeof value === 'number' && Number.isFinite(value) ? value : null;

export function normalizeOpenAiUsage(usage) {
  const prompt = finiteNumber(usage?.prompt_tokens);
  const input = prompt ?? finiteNumber(usage?.input_tokens);
  const output = finiteNumber(usage?.completion_tokens) ?? finiteNumber(usage?.output_tokens);
  let cached = finiteNumber(usage?.prompt_tokens_details?.cached_tokens);
  if (cached === null) cached = finiteNumber(usage?.prompt_cache_hit_tokens);
  if (cached === null) cached = finiteNumber(usage?.cached_tokens);
  if (cached === null) cached = finiteNumber(usage?.cache_read_input_tokens);
  const cachedInputTokens = Math.max(0, Math.min(Math.trunc(cached ?? 0), input ?? Number.MAX_SAFE_INTEGER));
  const cacheCreationInputTokens = Math.max(0, Math.trunc(finiteNumber(usage?.cache_creation_input_tokens) ?? 0));
  return { inputTokens: input, outputTokens: output, cachedInputTokens, cacheCreationInputTokens };
}

export function normalizeAnthropicUsage(usage) {
  const baseInput = finiteNumber(usage?.input_tokens);
  const cacheCreationInputTokens = Math.max(0, Math.trunc(finiteNumber(usage?.cache_creation_input_tokens) ?? 0));
  const cachedInputTokens = Math.max(0, Math.trunc(finiteNumber(usage?.cache_read_input_tokens) ?? 0));
  const outputTokens = finiteNumber(usage?.output_tokens);
  const hasInputSignal = baseInput !== null || finiteNumber(usage?.cache_creation_input_tokens) !== null || finiteNumber(usage?.cache_read_input_tokens) !== null;
  // Với Anthropic, input_tokens chỉ là phần chưa cache; tổng prompt gồm cả cache
  // creation + cache read. Ghi tổng vào input_tokens để ngân sách không bị hụt.
  return {
    inputTokens: hasInputSignal ? (baseInput ?? 0) + cacheCreationInputTokens + cachedInputTokens : null,
    outputTokens,
    cachedInputTokens,
    cacheCreationInputTokens
  };
}

export function normalizeProviderUsage(providerType, usage) {
  return providerType === 'anthropic' ? normalizeAnthropicUsage(usage) : normalizeOpenAiUsage(usage);
}

export function anthropicPromptCacheSystem(promptParts) {
  if (!promptParts?.stable || !promptParts?.dynamic) return null;
  return [
    { type: 'text', text: promptParts.stable, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: promptParts.dynamic }
  ];
}
