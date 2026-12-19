import { ApiError } from './security.js';

export const ah = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export function requireJson(req) {
  if (!req.is('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu phải có Content-Type application/json.');
}

export function sendError(res, status, code, message, details = null) {
  return res.status(status).json({ error: message, code, ...(details ? { details } : {}) });
}
