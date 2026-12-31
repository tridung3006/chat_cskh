import net from 'node:net';
import { config } from './config.js';
import { db } from './db.js';

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isLocalHostname(hostname) {
  const value = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return value === 'localhost' || value === '127.0.0.1' || value === '::1';
}

function parseUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) throw new ApiError(400, 'INVALID_URL', 'URL không được để trống.');
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    throw new ApiError(400, 'INVALID_URL', 'URL không hợp lệ.');
  }
}

export function normalizeWebsiteUrl(raw) {
  const url = parseUrl(raw);
  if (!['https:', 'http:'].includes(url.protocol)) throw new ApiError(400, 'INVALID_URL', 'Website phải dùng HTTPS.');
  if (url.username || url.password) throw new ApiError(400, 'INVALID_URL', 'URL không được chứa thông tin đăng nhập.');
  if (url.protocol === 'http:' && !(config.allowLocalUrls && !config.isProduction && isLocalHostname(url.hostname))) {
    throw new ApiError(400, 'INVALID_URL', 'Website phải dùng HTTPS (HTTP chỉ cho phép với localhost khi bật ALLOW_LOCAL_URLS).');
  }
  if (url.port && !isLocalHostname(url.hostname)) throw new ApiError(400, 'INVALID_URL', 'Không hỗ trợ cổng tùy chỉnh cho website công khai.');
  if (url.href.length > 500) throw new ApiError(400, 'INVALID_URL', 'URL quá dài.');
  url.hash = '';
  return url.href;
}

export function normalizeOrigin(raw) {
  const url = parseUrl(raw);
  if (!['https:', 'http:'].includes(url.protocol)) throw new ApiError(400, 'INVALID_ORIGIN', 'Domain phải dùng HTTPS.');
  if (url.username || url.password) throw new ApiError(400, 'INVALID_ORIGIN', 'Domain không được chứa thông tin đăng nhập.');
  if (url.protocol === 'http:' && !(config.allowLocalUrls && !config.isProduction && isLocalHostname(url.hostname))) {
    throw new ApiError(400, 'INVALID_ORIGIN', 'Domain phải dùng HTTPS (HTTP chỉ cho phép với localhost khi bật ALLOW_LOCAL_URLS).');
  }
  if (url.port && !isLocalHostname(url.hostname)) throw new ApiError(400, 'INVALID_ORIGIN', 'Không hỗ trợ cổng tùy chỉnh cho domain công khai.');
  if (url.pathname !== '/' && url.pathname !== '') {
    // Người dùng thường dán cả đường dẫn; origin vẫn là phần domain.
  }
  if (url.origin.length > 300) throw new ApiError(400, 'INVALID_ORIGIN', 'Domain quá dài.');
  return url.origin;
}

export function originFromRequest(req) {
  const origin = String(req.headers.origin || '').trim();
  if (origin && origin !== 'null') {
    try { return new URL(origin).origin; } catch {}
  }
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    try { return new URL(referer).origin; } catch {}
  }
  return '';
}

export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

export function consumeRateLimit(key, limit, windowSeconds) {
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
  db.prepare(`INSERT INTO rate_limits(key, window_start, count) VALUES (?, ?, 1)
    ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1`).run(key, windowStart);
  const row = db.prepare('SELECT count FROM rate_limits WHERE key = ? AND window_start = ?').get(key, windowStart);
  const allowed = Number(row?.count || 0) <= limit;
  const retryAfter = Math.max(1, windowStart + windowSeconds - Math.floor(Date.now() / 1000));
  return { allowed, count: Number(row?.count || 0), retryAfter };
}

export function cleanupRateLimits() {
  const cutoff = Math.floor(Date.now() / 1000) - 3600;
  db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(cutoff);
}

export function sanitizeErrorMessage(value, max = 300) {
  return String(value || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{8,}|re_[A-Za-z0-9_-]{8,})\b/g, '[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, max);
}

export function isPrivateIp(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19));
  }
  const value = address.toLowerCase();
  if (value.startsWith('::ffff:')) return isPrivateIp(value.slice(7));
  return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') ||
    value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb') ||
    value.startsWith('ff');
}

export function parsePagination(query, { defaultSize = 20, maxSize = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1);
  const pageSize = Math.max(1, Math.min(maxSize, Number.parseInt(query.pageSize || String(defaultSize), 10) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function parseDateRange(query, defaultDays = 30) {
  const end = query.to ? new Date(query.to) : new Date();
  const start = query.from ? new Date(query.from) : new Date(end.getTime() - defaultDays * 86400000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new ApiError(400, 'INVALID_DATE', 'Khoảng thời gian không hợp lệ.');
  if (start > end) throw new ApiError(400, 'INVALID_DATE', 'Ngày bắt đầu phải trước ngày kết thúc.');
  return { from: start.toISOString(), to: end.toISOString() };
}
