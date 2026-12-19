import express from 'express';
import { db, nowIso, audit } from '../db.js';
import { ApiError, clientIp, consumeRateLimit } from '../security.js';
import { getSessionUser, loginWithPassword, logoutSession, requireAuth } from '../auth.js';
import { hashPassword, verifyPassword } from '../crypto.js';
import { config } from '../config.js';
import { ah } from '../http.js';

const router = express.Router();

router.get('/status', (_req, res) => {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  res.json({ setupRequired: count === 0, loginAvailable: count > 0 });
});

router.post('/login', ah(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
  const password = String(req.body?.password || '');
  if (!email || !password) throw new ApiError(400, 'INVALID_CREDENTIALS', 'Vui lòng nhập email và mật khẩu.');
  const ip = clientIp(req);
  const ipLimit = consumeRateLimit(`login:ip:${ip}`, config.loginPerIpQuarterHour, 900);
  const emailLimit = consumeRateLimit(`login:email:${email}`, config.loginPerEmailQuarterHour, 900);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    res.setHeader('Retry-After', String(Math.max(ipLimit.retryAfter, emailLimit.retryAfter)));
    throw new ApiError(429, 'RATE_LIMITED', 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.');
  }
  const user = loginWithPassword(email, password, req, res);
  if (!user) {
    audit({ action: 'auth.login_failed', entityType: 'user', ip });
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }
  audit({ userId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id, ip });
  res.json({ user });
}));

router.post('/logout', (req, res) => {
  const user = getSessionUser(req);
  logoutSession(req, res);
  if (user) audit({ userId: user.id, action: 'auth.logout', entityType: 'user', entityId: user.id, ip: clientIp(req) });
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.patch('/account', requireAuth, ah(async (req, res) => {
  const name = String(req.body?.name ?? req.user.name).trim().slice(0, 80);
  if (name.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên phải có ít nhất 2 ký tự.');
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const newPassword = req.body?.newPassword ? String(req.body.newPassword) : '';
  if (newPassword) {
    if (newPassword.length < 8) throw new ApiError(400, 'WEAK_PASSWORD', 'Mật khẩu mới phải dài ít nhất 8 ký tự.');
    if (!verifyPassword(String(req.body?.currentPassword || ''), row.password_hash)) throw new ApiError(400, 'WRONG_PASSWORD', 'Mật khẩu hiện tại không đúng.');
    db.prepare('UPDATE users SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(name, hashPassword(newPassword), nowIso(), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user.id, req.user.sessionId);
  } else {
    db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(name, nowIso(), req.user.id);
  }
  audit({ userId: req.user.id, action: 'account.update', entityType: 'user', entityId: req.user.id, details: { passwordChanged: Boolean(newPassword) }, ip: clientIp(req) });
  const updated = db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: updated });
}));

export default router;
