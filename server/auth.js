import { config } from './config.js';
import { db, nowIso } from './db.js';
import { ApiError, clientIp } from './security.js';
import { newId, randomToken, sha256, verifyPassword } from './crypto.js';

export const SESSION_COOKIE = 'cs_admin_session';

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export function getSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = db.prepare(`SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.name, u.role, u.disabled
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha256(token));
  if (!row || row.disabled || row.expires_at <= nowIso()) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, sessionId: row.session_id };
}

export function loginWithPassword(email, password, req, res) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND disabled = 0').get(normalized);
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) return null;
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionDays * 86400000);
  const p = db.prepare(`INSERT INTO sessions(id, user_id, token_hash, expires_at, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  p.run(newId(), user.id, sha256(token), expires.toISOString(), clientIp(req), String(req.headers['user-agent'] || '').slice(0, 300), nowIso());
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
    maxAge: config.sessionDays * 86400000
  });
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

export function logoutSession(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function requireAuth(req, _res, next) {
  if (config.adminAllowedIps.length && !config.adminAllowedIps.includes(clientIp(req))) {
    return next(new ApiError(403, 'IP_NOT_ALLOWED', 'Địa chỉ IP quản trị không được phép.'));
  }
  const user = getSessionUser(req);
  if (!user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn.'));
  req.user = user;
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập.'));
    if (!roles.includes(req.user.role)) return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.'));
    next();
  };
}

export function botAccess(user, botId) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId);
  if (!bot) return null;
  if (user.role === 'owner' || user.role === 'admin') return { bot, accessLevel: 'editor', canManage: true };
  const member = db.prepare('SELECT access_level FROM bot_members WHERE user_id = ? AND bot_id = ?').get(user.id, botId);
  if (!member) return null;
  return { bot, accessLevel: member.access_level, canManage: false };
}

export function authorizeBot(req, botId, { write = false, manage = false } = {}) {
  const result = botAccess(req.user, botId);
  if (!result) throw new ApiError(404, 'BOT_NOT_FOUND', 'Không tìm thấy chatbot hoặc bạn không có quyền truy cập.');
  if (manage && !result.canManage) throw new ApiError(403, 'FORBIDDEN', 'Chỉ quản trị viên mới có thể thay đổi thiết lập này.');
  if (write && result.accessLevel !== 'editor') throw new ApiError(403, 'READ_ONLY', 'Bạn chỉ có quyền xem chatbot này.');
  return result;
}

export function accessibleBotIds(user) {
  if (user.role === 'owner' || user.role === 'admin') return null;
  return db.prepare('SELECT bot_id FROM bot_members WHERE user_id = ?').all(user.id).map(r => r.bot_id);
}

export function accessibleBots(user) {
  if (user.role === 'owner' || user.role === 'admin') return db.prepare('SELECT * FROM bots ORDER BY updated_at DESC').all();
  return db.prepare(`SELECT b.* FROM bots b JOIN bot_members m ON m.bot_id = b.id WHERE m.user_id = ? ORDER BY b.updated_at DESC`).all(user.id);
}

export function userCanEditBot(user, botId) {
  const access = botAccess(user, botId);
  return Boolean(access && access.accessLevel === 'editor');
}

export function userCanManageBot(user) {
  return user?.role === 'owner' || user?.role === 'admin';
}
