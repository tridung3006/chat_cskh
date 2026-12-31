import express from 'express';
import { db, nowIso, parseJson, audit } from '../db.js';
import { ApiError, parsePagination, clientIp } from '../security.js';
import { requireAuth, authorizeBot, accessibleBotIds, botAccess } from '../auth.js';
import { ah } from '../http.js';
import { getDraftConfig } from '../bot-service.js';
import { LEAD_STATUSES, LEAD_EMAIL_STATUSES } from '../../shared/lead-capture.js';
import {
  listConsentVersions, publicLeadEmailSettings, saveLeadEmailSettings, sendTestLeadEmail,
  getLeadRow, retryLeadEmailNow, purgeExpiredLeads } from '../lead-service.js';

export const leadCaptureRouter = express.Router({ mergeParams: true });
leadCaptureRouter.use(requireAuth);

function adminAccess(req, options = {}) {
  return authorizeBot(req, req.params.botId, options).bot;
}

leadCaptureRouter.get('/consent-versions', (req, res) => {
  const bot = adminAccess(req);
  res.json({ versions: listConsentVersions(bot.id, bot.published_version), publishedVersion: bot.published_version });
});

leadCaptureRouter.get('/email-settings', (req, res) => {
  const bot = adminAccess(req);
  res.json({ emailSettings: publicLeadEmailSettings(bot.id) });
});

leadCaptureRouter.put('/email-settings', (req, res) => {
  const bot = adminAccess(req, { manage: true });
  const emailSettings = saveLeadEmailSettings(bot.id, req.body || {});
  audit({ userId: req.user.id, botId: bot.id, action: 'lead_email.update', entityType: 'lead_email_settings', entityId: bot.id, details: { hasApiKey: emailSettings.hasApiKey, senderEmail: emailSettings.senderEmail, recipientCount: emailSettings.recipientEmails.length }, ip: clientIp(req) });
  res.json({ emailSettings });
});

leadCaptureRouter.post('/email-settings/test', ah(async (req, res) => {
  const bot = adminAccess(req, { manage: true });
  const result = await sendTestLeadEmail(bot.id, getDraftConfig(bot.id));
  audit({ userId: req.user.id, botId: bot.id, action: 'lead_email.test', entityType: 'lead_email_settings', entityId: bot.id, details: { ok: Boolean(result.ok), code: result.error?.code || null }, ip: clientIp(req) });
  res.json(result);
}));

export const leadsRouter = express.Router();
leadsRouter.use(requireAuth);

const words = { new: 'Mới', contacted: 'Đã liên hệ', in_progress: 'Đang xử lý', completed: 'Hoàn tất' };

function getFilter(req) {
  const where = ['1 = 1'];
  const params = [];
  if (req.query.botId) {
    const { bot } = authorizeBot(req, String(req.query.botId));
    where.push('l.bot_id = ?'); params.push(bot.id);
  } else {
    const allowed = accessibleBotIds(req.user);
    if (allowed !== null) {
      if (!allowed.length) { where.push('1 = 0'); }
      else { where.push(`l.bot_id IN (${allowed.map(() => '?').join(',')})`); params.push(...allowed); }
    }
  }
  if (req.query.status) {
    const status = String(req.query.status);
    if (!LEAD_STATUSES.includes(status)) throw new ApiError(400, 'INVALID_LEAD_STATUS', 'Trạng thái xử lý không hợp lệ.');
    where.push('l.status = ?'); params.push(status);
  }
  if (req.query.emailStatus) {
    const emailStatus = String(req.query.emailStatus);
    if (!LEAD_EMAIL_STATUSES.includes(emailStatus)) throw new ApiError(400, 'INVALID_EMAIL_STATUS', 'Trạng thái email không hợp lệ.');
    where.push('l.email_status = ?'); params.push(emailStatus);
  }
  const parseDate = (value, endOfDay = false) => {
    if (!value) return null;
    const text = String(value);
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
    const date = new Date(dateOnly ? `${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : text);
    if (Number.isNaN(date.getTime())) throw new ApiError(400, 'INVALID_DATE', 'Ngày lọc không hợp lệ.');
    return date.toISOString();
  };
  const from = parseDate(req.query.from), to = parseDate(req.query.to, true);
  if (from && to && from > to) throw new ApiError(400, 'INVALID_DATE', 'Ngày bắt đầu phải trước ngày kết thúc.');
  if (from) { where.push('l.created_at >= ?'); params.push(from); }
  if (to) { where.push('l.created_at <= ?'); params.push(to); }
  const search = String(req.query.search || '').trim().slice(0, 200);
  if (search) {
    const like = `%${search}%`;
    where.push('(l.lead_code LIKE ? OR l.note LIKE ? OR l.fields_json LIKE ? OR l.consent_title LIKE ?)');
    params.push(like, like, like, like);
  }
  return { where: where.join(' AND '), params, search };
}

function mapLead(row, user, detail = false) {
  const access = botAccess(user, row.bot_id);
  const fields = parseJson(row.fields_json, []);
  const base = {
    id: row.id, leadCode: row.lead_code, botId: row.bot_id, botName: row.bot_name || '',
    status: row.status, statusLabel: words[row.status] || row.status, note: detail ? row.note || '' : undefined,
    emailStatus: row.email_status, emailAttempts: Number(row.email_attempts || 0),
    emailLastAttemptAt: row.email_last_attempt_at || null, emailSentAt: row.email_sent_at || null,
    emailLastError: row.email_last_error || '', emailNextAttemptAt: row.email_next_attempt_at || null,
    consentVersion: row.consent_version, consentAccepted: Boolean(row.consent_accepted),
    consentAcceptedAt: row.consent_accepted_at, retentionDays: row.retention_days,
    createdAt: row.created_at, updatedAt: row.updated_at, expiresAt: row.expires_at, fields,
    permissions: { write: Boolean(access?.accessLevel === 'editor'), manage: Boolean(access?.canManage) }
  };
  if (!detail) return base;
  return {
    ...base, note: row.note || '',
    consentVersionId: row.consent_version_id || null, consentTitle: row.consent_title || '',
    consentText: row.consent_text || '', consentCheckboxLabel: row.consent_checkbox_label || '',
    controllerName: row.controller_name || '', resendMessageId: row.resend_message_id || null
  };
}

leadsRouter.get('/', (req, res) => {
  const { where, params } = getFilter(req);
  const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 25, maxSize: 100 });
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${where}`).get(...params).n || 0);
  const rows = db.prepare(`SELECT l.*, b.name AS bot_name FROM leads l JOIN bots b ON b.id = l.bot_id
    WHERE ${where} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, offset);
  res.json({
    leads: rows.map(row => mapLead(row, req.user, false)),
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
  });
});

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

leadsRouter.get('/export.csv', (req, res) => {
  const { where, params } = getFilter(req);
  const rows = db.prepare(`SELECT l.*, b.name AS bot_name FROM leads l JOIN bots b ON b.id = l.bot_id
    WHERE ${where} ORDER BY l.created_at DESC LIMIT 50000`).all(...params);
  const byId = new Map();
  for (const row of rows) for (const field of parseJson(row.fields_json, [])) {
    if (!byId.has(field.id)) byId.set(field.id, { id: field.id, label: field.label || 'Trường thông tin' });
  }
  const labels = [...byId.values()].map(field => field.label);
  const fieldColumns = [...byId.values()].map(field => labels.filter(label => label === field.label).length > 1
    ? `${field.label} [${field.id.slice(0, 8)}]` : field.label);
  const columns = ['Mã yêu cầu', 'Chatbot', 'Thời gian gửi', 'Hết hạn lưu trữ', 'Trạng thái xử lý', 'Trạng thái email',
    'Số lần gửi email', 'Phiên bản đồng ý', 'Thời điểm đồng ý', 'Ghi chú nội bộ', 'Lỗi email gần nhất', ...fieldColumns,
    'Nhãn checkbox đồng ý', 'Tiêu đề nội dung đồng ý', 'Nội dung đồng ý'];
  const lines = [columns.map(csvCell).join(',')];
  for (const row of rows) {
    const fields = new Map(parseJson(row.fields_json, []).map(field => [field.id, field.displayValue || field.value || '']));
    const values = [
      row.lead_code, row.bot_name, row.created_at, row.expires_at, row.status, row.email_status, row.email_attempts,
      `v${row.consent_version}`, row.consent_accepted_at, row.note || '', row.email_last_error || '',
      ...[...byId.keys()].map(id => fields.get(id) ?? ''),
      row.consent_checkbox_label || '', row.consent_title || '', row.consent_text || ''
    ];
    lines.push(values.map(csvCell).join(','));
  }
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chat-studio-customer-leads-${date}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

leadsRouter.post('/purge-expired', (req, res) => {
  const botId = req.body?.botId ? String(req.body.botId) : null;
  if (botId) authorizeBot(req, botId, { manage: true });
  else if (req.user.role !== 'owner' && req.user.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Chỉ quản trị viên mới có thể dọn dữ liệu khách hàng hết hạn.');
  const deleted = purgeExpiredLeads(botId);
  res.json({ ok: true, deleted });
});

function findLeadAuthorized(req, options = {}) {
  const lead = getLeadRow(String(req.params.id || ''));
  if (!lead) throw new ApiError(404, 'LEAD_NOT_FOUND', 'Không tìm thấy yêu cầu tư vấn.');
  const access = authorizeBot(req, lead.bot_id, options);
  return { lead, access };
}

leadsRouter.get('/:id', (req, res) => {
  const { lead } = findLeadAuthorized(req);
  res.json({ lead: mapLead({ ...lead, bot_name: authorizeBot(req, lead.bot_id).bot.name }, req.user, true) });
});

leadsRouter.patch('/:id', (req, res) => {
  const { lead } = findLeadAuthorized(req, { write: true });
  const body = req.body || {};
  const hasStatus = Object.hasOwn(body, 'status');
  const hasNote = Object.hasOwn(body, 'note');
  if (!hasStatus && !hasNote) throw new ApiError(400, 'NO_LEAD_CHANGES', 'Cần chọn trạng thái hoặc nhập ghi chú.');
  const status = hasStatus ? String(body.status) : lead.status;
  if (!LEAD_STATUSES.includes(status)) throw new ApiError(400, 'INVALID_LEAD_STATUS', 'Trạng thái xử lý không hợp lệ.');
  const note = hasNote ? String(body.note ?? '').replace(/\0/g, '').trim().slice(0, 5000) : lead.note || '';
  const t = nowIso();
  db.prepare('UPDATE leads SET status = ?, note = ?, updated_at = ? WHERE id = ? AND bot_id = ?').run(status, note, t, lead.id, lead.bot_id);
  audit({ userId: req.user.id, botId: lead.bot_id, action: 'lead.update', entityType: 'lead', entityId: lead.id, details: { status, noteChanged: hasNote && note !== (lead.note || '') }, ip: clientIp(req) });
  const updated = getLeadRow(lead.id);
  res.json({ lead: mapLead({ ...updated, bot_name: authorizeBot(req, lead.bot_id).bot.name }, req.user, true) });
});

leadsRouter.post('/:id/retry-email', ah(async (req, res) => {
  const { lead } = findLeadAuthorized(req, { write: true });
  if (lead.email_status === 'sent') throw new ApiError(409, 'EMAIL_ALREADY_SENT', 'Email thông báo đã được gửi thành công.');
  const result = await retryLeadEmailNow(lead.id);
  audit({ userId: req.user.id, botId: lead.bot_id, action: 'lead.email.retry', entityType: 'lead', entityId: lead.id, details: { ok: Boolean(result.sent), code: result.code || null }, ip: clientIp(req) });
  const updated = getLeadRow(lead.id);
  res.json({ ok: Boolean(result.sent), result, lead: mapLead({ ...updated, bot_name: authorizeBot(req, lead.bot_id).bot.name }, req.user, true) });
}));

leadsRouter.delete('/:id', (req, res) => {
  const { lead } = findLeadAuthorized(req, { manage: true });
  db.prepare('DELETE FROM leads WHERE id = ? AND bot_id = ?').run(lead.id, lead.bot_id);
  audit({ userId: req.user.id, botId: lead.bot_id, action: 'lead.delete', entityType: 'lead', entityId: lead.id, details: { by: req.user.id }, ip: clientIp(req) });
  res.json({ ok: true });
});
