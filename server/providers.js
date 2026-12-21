import { db } from './db.js';
import { decryptSecret } from './crypto.js';
import { ApiError, sanitizeErrorMessage } from './security.js';
import { resolveFetchTarget } from './crawler.js';
import { anthropicPromptCacheSystem, normalizeAnthropicUsage, normalizeOpenAiUsage } from './prompt-cache.js';
import { costFromPricing, findPricingRow } from './pricing.js';

export class ProviderError extends Error {
  constructor(code, message, { status = 0, retryable = false } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const OPENAI_TYPES = new Set(['deepseek', 'openai', 'gemini', 'custom']);
// DeepSeek V4.1 Flash defaults to thinking mode. Chat Studio's previous default
// (deepseek-chat) was the non-thinking mode, so keep that behaviour when the new
// documented Flash model is selected on the official DeepSeek provider type.
const DEEPSEEK_NON_THINKING_MODELS = new Set(['deepseek-flash']);

function trimSlash(value) { return String(value || '').replace(/\/+$/, ''); }

export function chatEndpoint(provider) {
  const base = trimSlash(provider.baseUrl);
  if (provider.type === 'anthropic') {
    if (base.endsWith('/messages')) return base;
    if (base.endsWith('/v1')) return `${base}/messages`;
    return `${base}/v1/messages`;
  }
  if (base.endsWith('/chat/completions')) return base;
  return `${base}/chat/completions`;
}

export function modelsEndpoint(provider) {
  const base = trimSlash(provider.baseUrl);
  if (provider.type === 'anthropic') {
    if (base.endsWith('/models')) return base;
    if (base.endsWith('/v1')) return `${base}/models`;
    return `${base}/v1/models`;
  }
  if (base.endsWith('/chat/completions')) return base.replace(/\/chat\/completions$/, '/models');
  return `${base}/models`;
}

export async function validateProviderBaseUrl(raw, type) {
  const value = trimSlash(String(raw || ''));
  let url;
  try { url = new URL(value); } catch { throw new ApiError(400, 'INVALID_PROVIDER_URL', 'Base URL của nhà cung cấp không hợp lệ.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new ApiError(400, 'INVALID_PROVIDER_URL', 'Base URL phải là HTTPS và không chứa thông tin đăng nhập.');
  try { await resolveFetchTarget(url.href, { requireHttps: true }); }
  catch (error) { throw new ApiError(400, 'INVALID_PROVIDER_URL', `Base URL không an toàn hoặc không phân giải được: ${error.message}`); }
  if (type === 'anthropic' && url.protocol !== 'https:') throw new ApiError(400, 'INVALID_PROVIDER_URL', 'Anthropic yêu cầu HTTPS.');
  return trimSlash(url.href);
}

function headersFor(provider) {
  if (provider.type === 'anthropic') {
    return {
      'content-type': 'application/json',
      'x-api-key': provider.apiKey || '',
      'anthropic-version': '2023-06-01'
    };
  }
  const headers = { 'content-type': 'application/json' };
  if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
  return headers;
}

async function httpError(response) {
  let detail = '';
  try {
    const raw = await response.text();
    try {
      const data = JSON.parse(raw);
      detail = data?.error?.message || data?.message || data?.error || raw;
    } catch { detail = raw; }
  } catch {}
  const message = sanitizeErrorMessage(detail || `HTTP ${response.status}`, 400);
  let code = `HTTP_${response.status}`;
  if ([401, 403].includes(response.status)) code = 'PROVIDER_AUTH';
  else if (response.status === 429) code = 'PROVIDER_RATE_LIMIT';
  else if (response.status === 404) code = 'PROVIDER_NOT_FOUND';
  else if (response.status >= 500) code = 'PROVIDER_UNAVAILABLE';
  throw new ProviderError(code, message, { status: response.status, retryable: response.status === 429 || response.status >= 500 });
}

async function request(provider, path, { method = 'POST', body = null, timeoutMs = 30_000, acceptStream = false } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: { ...headersFor(provider), ...(acceptStream ? { accept: 'text/event-stream' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error'
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new ProviderError('PROVIDER_TIMEOUT', 'Nhà cung cấp AI phản hồi quá thời gian chờ.', { retryable: true });
    }
    throw new ProviderError('PROVIDER_UNREACHABLE', `Không kết nối được nhà cung cấp AI: ${sanitizeErrorMessage(error?.cause?.code || error?.message || 'network error', 150)}`, { retryable: true });
  }
  return response;
}

async function readSse(response, onData) {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleBlock = async block => {
    const dataLines = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart());
    const data = dataLines.join('\n').trim();
    if (!data || data === '[DONE]') return;
    try { await onData(JSON.parse(data)); } catch (error) { if (error instanceof SyntaxError) return; throw error; }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';
    for (const block of blocks) await handleBlock(block);
  }
  buffer += decoder.decode();
  if (buffer.trim()) await handleBlock(buffer);
}

function contentFromOpenAi(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(part => typeof part === 'string' ? part : (part?.text || '')).join('');
  return '';
}

function normalizeMessages(messages) {
  return messages
    .filter(m => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content }));
}

function anthropicMessages(messages) {
  const merged = [];
  for (const message of normalizeMessages(messages).filter(m => m.role !== 'system')) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) last.content += `\n\n${message.content}`;
    else merged.push({ role: message.role, content: message.content });
  }
  if (merged.length && merged[0].role !== 'user') merged.unshift({ role: 'user', content: 'Xin chào' });
  return merged;
}

async function openAiLike(provider, options, streaming) {
  const { model, messages, temperature, maxTokens, timeoutMs } = options;
  const baseBody = {
    model, messages: normalizeMessages(messages), temperature, max_tokens: maxTokens,
    ...(provider.type === 'deepseek' && DEEPSEEK_NON_THINKING_MODELS.has(String(model || '').toLowerCase())
      ? { thinking: { type: 'disabled' } } : {})
  };
  const execute = async withUsageOption => {
    const body = streaming
      ? { ...baseBody, stream: true, ...(withUsageOption ? { stream_options: { include_usage: true } } : {}) }
      : baseBody;
    return request(provider, chatEndpoint(provider), { body, timeoutMs, acceptStream: streaming });
  };
  let response = await execute(streaming);
  if (streaming && response.status === 400) {
    let sample = '';
    try { sample = await response.clone().text(); } catch {}
    if (sample.toLowerCase().includes('stream_options')) response = await execute(false);
  }
  if (!response.ok) await httpError(response);
  const contentType = String(response.headers.get('content-type') || '');
  if (!streaming || !contentType.includes('text/event-stream')) {
    const data = await response.json().catch(() => null);
    const content = contentFromOpenAi(data);
    if (!content) throw new ProviderError('EMPTY_RESPONSE', 'Nhà cung cấp AI không trả về nội dung.');
    return {
      content,
      ...normalizeOpenAiUsage(data?.usage),
      reportedModel: typeof data?.model === 'string' ? data.model.slice(0, 120) : null
    };
  }
  let content = '';
  let reportedModel = null;
  let usageTotals = normalizeOpenAiUsage(null);
  await readSse(response, async data => {
    if (typeof data?.model === 'string') reportedModel = data.model.slice(0, 120);
    const delta = data?.choices?.[0]?.delta?.content;
    if (typeof delta === 'string' && delta) {
      content += delta;
      if (options.onToken) await options.onToken(delta);
    } else if (Array.isArray(delta)) {
      for (const part of delta) {
        const text = typeof part === 'string' ? part : part?.text;
        if (text) { content += text; if (options.onToken) await options.onToken(text); }
      }
    }
    if (data?.usage) usageTotals = normalizeOpenAiUsage(data.usage);
  });
  if (!content.trim()) throw new ProviderError('EMPTY_RESPONSE', 'Nhà cung cấp AI không trả về nội dung.');
  return { content, ...usageTotals, reportedModel };
}

async function anthropic(provider, options, streaming) {
  const { model, messages, temperature, maxTokens, timeoutMs } = options;
  const system = normalizeMessages(messages).filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const promptParts = options.promptCacheParts;
  // Anthropic prompt caching là tường minh bằng cache breakpoint. Chỉ phần hướng dẫn
  // ổn định được đánh dấu; RAG context theo từng câu hỏi nằm ở block riêng, không cache.
  const systemPayload = anthropicPromptCacheSystem(promptParts) || (system || undefined);
  const body = {
    model,
    system: systemPayload,
    messages: anthropicMessages(messages),
    max_tokens: maxTokens,
    temperature,
    stream: streaming
  };
  const response = await request(provider, chatEndpoint(provider), { body, timeoutMs, acceptStream: streaming });
  if (!response.ok) await httpError(response);
  const contentType = String(response.headers.get('content-type') || '');
  if (!streaming || !contentType.includes('text/event-stream')) {
    const data = await response.json().catch(() => null);
    const content = Array.isArray(data?.content) ? data.content.filter(x => x.type === 'text').map(x => x.text).join('') : '';
    if (!content) throw new ProviderError('EMPTY_RESPONSE', 'Anthropic không trả về nội dung.');
    return {
      content,
      ...normalizeAnthropicUsage(data?.usage),
      reportedModel: typeof data?.model === 'string' ? data.model.slice(0, 120) : null
    };
  }
  let content = '';
  let reportedModel = null;
  let rawUsage = {};
  const mergeUsage = usage => {
    if (!usage || typeof usage !== 'object') return;
    for (const key of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) {
      if (Number.isFinite(usage[key])) rawUsage[key] = usage[key];
    }
  };
  await readSse(response, async data => {
    if (data?.type === 'message_start') {
      if (typeof data.message?.model === 'string') reportedModel = data.message.model.slice(0, 120);
      mergeUsage(data.message?.usage);
    } else if (data?.type === 'content_block_delta' && data?.delta?.type === 'text_delta' && data.delta.text) {
      content += data.delta.text;
      if (options.onToken) await options.onToken(data.delta.text);
    } else if (data?.type === 'message_delta' && data?.usage) {
      mergeUsage(data.usage);
    } else if (data?.type === 'error') {
      throw new ProviderError('PROVIDER_ERROR', sanitizeErrorMessage(data.error?.message || 'Anthropic stream error', 300));
    }
  });
  if (!content.trim()) throw new ProviderError('EMPTY_RESPONSE', 'Anthropic không trả về nội dung.');
  return { content, ...normalizeAnthropicUsage(rawUsage), reportedModel };
}

export async function callProvider(provider, options) {
  const streaming = typeof options.onToken === 'function';
  const stream = await (provider.type === 'anthropic' ? anthropic(provider, options, streaming) : openAiLike(provider, options, streaming));
  return stream;
}

export async function listModels(provider, timeoutMs = 15_000) {
  const response = await request(provider, modelsEndpoint(provider), { method: 'GET', timeoutMs });
  if (!response.ok) await httpError(response);
  const data = await response.json().catch(() => null);
  const models = Array.isArray(data?.data) ? data.data.map(item => item.id).filter(Boolean) : [];
  return models.slice(0, 200);
}

export function resolveProviderForConfig(botId, configValue) {
  const ai = configValue?.ai || {};
  if (!ai.providerId) throw new ProviderError('AI_NOT_CONFIGURED', 'Chatbot chưa được cấu hình nhà cung cấp AI.');
  if (!ai.model || !String(ai.model).trim()) throw new ProviderError('AI_NOT_CONFIGURED', 'Chatbot chưa được cấu hình model AI.');
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(ai.providerId);
  if (!row) throw new ProviderError('AI_NOT_CONFIGURED', 'Nhà cung cấp AI đã bị xóa hoặc không tồn tại.');
  let apiKey = row.api_key_enc ? decryptSecret(row.api_key_enc) : '';
  let ownKey = false;
  if (ai.keyId) {
    const keyRow = db.prepare('SELECT encrypted_key FROM bot_ai_keys WHERE id = ? AND bot_id = ?').get(ai.keyId, botId);
    if (keyRow) { apiKey = decryptSecret(keyRow.encrypted_key); ownKey = true; }
  }
  if (row.type !== 'custom' && !apiKey) throw new ProviderError('AI_NOT_CONFIGURED', 'Chưa có API key cho nhà cung cấp AI này.');
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    apiKey,
    ownKey,
    defaultModel: row.default_model
  };
}

export function estimateCost(model, inputTokens, outputTokens, { cachedInputTokens = 0, at = new Date() } = {}) {
  if (!Number.isFinite(inputTokens) && !Number.isFinite(outputTokens)) return null;
  const rows = db.prepare(`SELECT model_pattern AS modelPattern, input_per_million AS inputPerMillion, output_per_million AS outputPerMillion,
    cached_input_per_million AS cachedInputPerMillion, offpeak_input_per_million AS offpeakInputPerMillion,
    offpeak_cached_input_per_million AS offpeakCachedInputPerMillion, offpeak_output_per_million AS offpeakOutputPerMillion
    FROM model_pricing`).all();
  const price = findPricingRow(rows, model);
  if (!price) return null;
  return costFromPricing(price, { model, inputTokens, outputTokens, cachedInputTokens, at });
}
