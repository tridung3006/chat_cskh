import express from 'express';
import { config } from '../config.js';
import { db, nowIso, transaction, getSetting, setSetting, audit } from '../db.js';
import { newId, hashPassword } from '../crypto.js';
import { ApiError } from '../security.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah } from '../http.js';

export const settingsRouter = express.Router();
settingsRouter.use(requireAuth);

function pricingRows() {
  return db.prepare(`SELECT model_pattern AS modelPattern, input_per_million AS inputPerMillion, output_per_million AS outputPerMillion,
    cached_input_per_million AS cachedInputPerMillion, offpeak_input_per_million AS offpeakInputPerMillion,
    offpeak_cached_input_per_million AS offpeakCachedInputPerMillion, offpeak_output_per_million AS offpeakOutputPerMillion,
    updated_at AS updatedAt FROM model_pricing ORDER BY model_pattern`).all();
}

settingsRouter.get('/', (_req, res) => {
  res.json({ workspace: getSetting('workspace', { name: 'Không gian làm việc', defaultLocale: 'vi', retentionDays: config.defaultRetentionDays }), pricing: pricingRows() });
});

settingsRouter.patch('/workspace', requireRole('owner', 'admin'), (req, res) => {
  const current = getSetting('workspace', {});
  const name = Object.hasOwn(req.body || {}, 'name') ? String(req.body.name || '').trim().slice(0, 80) : current.name;
  if (!name || name.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên không gian làm việc phải có ít nhất 2 ký tự.');
  const defaultLocale = ['vi', 'en'].includes(req.body?.defaultLocale) ? req.body.defaultLocale : (current.defaultLocale || 'vi');
  const retentionRaw = Object.hasOwn(req.body || {}, 'retentionDays') ? Number(req.body.retentionDays) : current.retentionDays;
  if (!Number.isInteger(retentionRaw) || retentionRaw < 1 || retentionRaw > 3650) throw new ApiError(400, 'INVALID_LIMIT', 'Thời gian lưu mặc định phải từ 1 đến 3650 ngày.');
  const next = { name, defaultLocale, retentionDays: retentionRaw };
  setSetting('workspace', next);
  audit({ userId: req.user.id, action: 'workspace.update', entityType: 'settings', entityId: 'workspace', details: next });
  res.json({ workspace: next });
});

settingsRouter.get('/pricing', (_req, res) => res.json({ pricing: pricingRows() }));

settingsRouter.put('/pricing', requireRole('owner', 'admin'), (req, res) => {
  const pricing = req.body?.pricing;
  if (!Array.isArray(pricing) || pricing.length > 100) throw new ApiError(400, 'INVALID_PRICING', 'Bảng giá phải là danh sách tối đa 100 dòng.');
  const seen = new Set();
  const normalized = [];
  for (const [index, row] of pricing.entries()) {
    const pattern = String(row?.modelPattern || '').trim().toLowerCase().slice(0, 120);
    const input = Number(row?.inputPerMillion);
    const output = Number(row?.outputPerMillion);
    const optionalPrice = value => value === null || value === undefined || value === '' ? null : Number(value);
    const cached = optionalPrice(row?.cachedInputPerMillion);
    const offpeakInput = optionalPrice(row?.offpeakInputPerMillion);
    const offpeakCached = optionalPrice(row?.offpeakCachedInputPerMillion);
    const offpeakOutput = optionalPrice(row?.offpeakOutputPerMillion);
    if (!pattern || seen.has(pattern)) throw new ApiError(400, 'INVALID_PRICING', `Dòng ${index + 1}: tên model trống hoặc bị trùng.`);
    if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0 || input > 100_000 || output > 100_000) {
      throw new ApiError(400, 'INVALID_PRICING', `Dòng ${index + 1}: đơn giá không hợp lệ.`);
    }
    if ([cached, offpeakInput, offpeakCached, offpeakOutput].some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 100_000))) {
      throw new ApiError(400, 'INVALID_PRICING', `Dòng ${index + 1}: đơn giá cache/giờ thấp điểm không hợp lệ.`);
    }
    seen.add(pattern);
    normalized.push([pattern, input, output, cached, offpeakInput, offpeakCached, offpeakOutput]);
  }
  const t = nowIso();
  transaction(() => {
    db.prepare('DELETE FROM model_pricing').run();
    const insert = db.prepare(`INSERT INTO model_pricing(model_pattern, input_per_million, output_per_million,
      cached_input_per_million, offpeak_input_per_million, offpeak_cached_input_per_million, offpeak_output_per_million, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const row of normalized) insert.run(...row, t);
  });
  audit({ userId: req.user.id, action: 'pricing.update', entityType: 'settings', entityId: 'model_pricing', details: { rows: normalized.length } });
  res.json({ pricing: pricingRows() });
});

export const usersRouter = express.Router();
usersRouter.use(requireAuth, requireRole('owner'));

function userItem(row) {
  const access = row.role === 'agent'
    ? db.prepare(`SELECT m.bot_id AS botId, b.name AS botName, m.access_level AS accessLevel FROM bot_members m JOIN bots b ON b.id = m.bot_id WHERE m.user_id = ? ORDER BY b.name`).all(row.id)
    : [];
  return { id: row.id, email: row.email, name: row.name, role: row.role, disabled: Boolean(row.disabled), createdAt: row.created_at, updatedAt: row.updated_at, botAccess: access };
}

function normalizeBotAccess(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const result = [];
  for (const item of input.slice(0, 500)) {
    const botId = String(item?.botId || '');
    if (!botId || seen.has(botId)) continue;
    if (!db.prepare('SELECT 1 FROM bots WHERE id = ?').get(botId)) throw new ApiError(400, 'INVALID_BOT_ACCESS', 'Chatbot được phân quyền không tồn tại.');
    seen.add(botId);
    result.push({ botId, accessLevel: item?.accessLevel === 'viewer' ? 'viewer' : 'editor' });
  }
  return result;
}

function applyBotAccess(userId, role, botAccess) {
  db.prepare('DELETE FROM bot_members WHERE user_id = ?').run(userId);
  if (role !== 'agent') return;
  const t = nowIso();
  const insert = db.prepare('INSERT INTO bot_members(user_id, bot_id, access_level, created_at) VALUES (?, ?, ?, ?)');
  for (const item of botAccess) insert.run(userId, item.botId, item.accessLevel, t);
}

usersRouter.get('/', (_req, res) => {
  res.json({ users: db.prepare('SELECT * FROM users ORDER BY created_at').all().map(userItem) });
});

usersRouter.post('/', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const role = ['owner', 'admin', 'agent'].includes(req.body?.role) ? req.body.role : 'agent';
  const password = String(req.body?.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new ApiError(400, 'INVALID_EMAIL', 'Email không hợp lệ.');
  if (name.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên phải có ít nhất 2 ký tự.');
  if (password.length < 8) throw new ApiError(400, 'WEAK_PASSWORD', 'Mật khẩu phải dài ít nhất 8 ký tự.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new ApiError(409, 'EMAIL_EXISTS', 'Email này đã có tài khoản.');
  const botAccess = normalizeBotAccess(req.body?.botAccess);
  const id = newId();
  const t = nowIso();
  transaction(() => {
    db.prepare('INSERT INTO users(id, email, name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, email, name, hashPassword(password), role, t, t);
    applyBotAccess(id, role, botAccess);
  });
  audit({ userId: req.user.id, action: 'user.create', entityType: 'user', entityId: id, details: { email, role, botCount: botAccess.length } });
  res.status(201).json({ user: userItem(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
});

usersRouter.patch('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
  const nextRole = Object.hasOwn(req.body || {}, 'role') && ['owner', 'admin', 'agent'].includes(req.body.role) ? req.body.role : row.role;
  const nextName = Object.hasOwn(req.body || {}, 'name') ? String(req.body.name || '').trim().slice(0, 80) : row.name;
  const nextDisabled = Object.hasOwn(req.body || {}, 'disabled') ? (req.body.disabled ? 1 : 0) : row.disabled;
  if (nextName.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Tên phải có ít nhất 2 ký tự.');
  if (row.role === 'owner' && nextRole !== 'owner' && db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND disabled = 0").get().n <= 1) {
    throw new ApiError(409, 'LAST_OWNER', 'Không thể hạ quyền chủ sở hữu cuối cùng.');
  }
  if (row.id === req.user.id && nextDisabled) throw new ApiError(400, 'SELF_DISABLE', 'Không thể tự vô hiệu hóa tài khoản đang đăng nhập.');
  const newPassword = req.body?.password ? String(req.body.password) : '';
  if (newPassword && newPassword.length < 8) throw new ApiError(400, 'WEAK_PASSWORD', 'Mật khẩu mới phải dài ít nhất 8 ký tự.');
  const botAccess = Object.hasOwn(req.body || {}, 'botAccess') ? normalizeBotAccess(req.body.botAccess) : null;
  transaction(() => {
    if (newPassword) {
      db.prepare('UPDATE users SET name = ?, role = ?, disabled = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(nextName, nextRole, nextDisabled, hashPassword(newPassword), nowIso(), row.id);
    } else {
      db.prepare('UPDATE users SET name = ?, role = ?, disabled = ?, updated_at = ? WHERE id = ?').run(nextName, nextRole, nextDisabled, nowIso(), row.id);
    }
    if (botAccess !== null) applyBotAccess(row.id, nextRole, botAccess);
    else if (nextRole !== 'agent') db.prepare('DELETE FROM bot_members WHERE user_id = ?').run(row.id);
    if (nextDisabled || newPassword) db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(row.id, req.user.sessionId || '');
  });
  audit({ userId: req.user.id, action: 'user.update', entityType: 'user', entityId: row.id, details: { role: nextRole, disabled: Boolean(nextDisabled), passwordChanged: Boolean(newPassword), botAccessChanged: botAccess !== null } });
  res.json({ user: userItem(db.prepare('SELECT * FROM users WHERE id = ?').get(row.id)) });
});

usersRouter.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
  if (row.id === req.user.id) throw new ApiError(400, 'SELF_DELETE', 'Không thể xóa tài khoản đang đăng nhập.');
  if (row.role === 'owner' && db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND disabled = 0").get().n <= 1) {
    throw new ApiError(409, 'LAST_OWNER', 'Không thể xóa chủ sở hữu cuối cùng.');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(row.id);
  audit({ userId: req.user.id, action: 'user.delete', entityType: 'user', entityId: row.id, details: { email: row.email, role: row.role } });
  res.json({ ok: true });
});
