import { config } from './config.js';
import { db, nowIso, parseJson, transaction, audit } from './db.js';
import { decryptSecret, encryptSecret, newId, randomToken, sha256 } from './crypto.js';
import { ApiError, sanitizeErrorMessage } from './security.js';
import {
  LEAD_REQUIRED_EMAIL_PLACEHOLDERS, LEAD_STATUSES, LEAD_EMAIL_STATUSES,
  defaultEmailNotificationSettings, defaultLeadCaptureConfig, validateLeadValues,
  validateLeadCaptureForPublish, normalizeLeadCaptureConfig, renderLeadEmail, buildDefaultConsentContent
} from '../shared/lead-capture.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class LeadEmailError extends Error {
  constructor(code, message, { httpStatus = 0, retryable = false } = {}) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryable = retryable;
  }
}

const str = (value, max = 200) => typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';
const emailValue = value => str(value, 254).toLowerCase();
const normalizeEmailList = value => {
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,;]+/) : [];
  const result = [];
  const seen = new Set();
  for (const raw of parts) {
    const email = emailValue(raw);
    if (!email || !EMAIL_RE.test(email)) {
      if (email || raw) throw new ApiError(400, 'INVALID_EMAIL_LIST', `Địa chỉ email không hợp lệ: ${str(raw, 120) || '(trống)'}.`);
      continue;
    }
    if (!seen.has(email)) { seen.add(email); result.push(email); }
  }
  return result;
};
const isEmail = value => EMAIL_RE.test(emailValue(value));

export function formatLeadTime(iso) {
  const date = new Date(iso || '');
  if (Number.isNaN(date.getTime())) return String(iso || '');
  try {
    const formatted = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).format(date);
    return `${formatted} (UTC+7)`;
  } catch { return date.toISOString(); }
}

export function createConsentVersionSnapshot(botId, version, leadCapture, userId = null, createdAt = nowIso()) {
  const cfg = normalizeLeadCaptureConfig(leadCapture);
  const fieldsSnapshot = cfg.fields.filter(field => field.enabled).map(field => ({
    id: field.id, type: field.type, label: field.label, required: field.required,
    options: field.options.map(option => ({ id: option.id, label: option.label }))
  }));
  const content = {
    title: cfg.consent.title, checkboxLabel: cfg.consent.checkboxLabel, text: cfg.consent.text,
    controllerName: cfg.privacy.controllerName, privacyPolicyUrl: cfg.privacy.privacyPolicyUrl,
    contactName: cfg.privacy.contactName, contactEmail: cfg.privacy.contactEmail,
    contactPhone: cfg.privacy.contactPhone, retentionDays: cfg.privacy.retentionDays, fieldsSnapshot
  };
  const hash = sha256(JSON.stringify(content));
  const result = db.prepare(`INSERT INTO lead_consent_versions(bot_id, version, config_hash, title, checkbox_label, text,
      controller_name, privacy_policy_url, contact_name, contact_email, contact_phone, retention_days, fields_snapshot_json, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(botId, version, hash, content.title, content.checkboxLabel, content.text, content.controllerName,
      content.privacyPolicyUrl, content.contactName, content.contactEmail, content.contactPhone,
      content.retentionDays, JSON.stringify(fieldsSnapshot), userId || null, createdAt);
  return Number(result.lastInsertRowid);
}

export function getConsentVersionRow(botId, version) {
  return db.prepare('SELECT * FROM lead_consent_versions WHERE bot_id = ? AND version = ?').get(botId, version) || null;
}

export function listConsentVersions(botId, currentVersion = null) {
  return db.prepare(`SELECT v.*, u.name AS created_by_name,
      (SELECT COUNT(*) FROM leads l WHERE l.consent_version_id = v.id) AS lead_count
    FROM lead_consent_versions v LEFT JOIN users u ON u.id = v.created_by
    WHERE v.bot_id = ? ORDER BY v.version DESC`).all(botId).map(row => ({
      id: row.id, version: row.version, configHash: row.config_hash, title: row.title, checkboxLabel: row.checkbox_label,
      text: row.text, controllerName: row.controller_name, privacyPolicyUrl: row.privacy_policy_url,
      contactName: row.contact_name, contactEmail: row.contact_email, contactPhone: row.contact_phone,
      retentionDays: row.retention_days, fields: parseJson(row.fields_snapshot_json, []),
      createdAt: row.created_at, createdByName: row.created_by_name || 'Hệ thống',
      active: currentVersion !== null && Number(row.version) === Number(currentVersion),
      leadCount: Number(row.lead_count || 0)
    }));
}

export function validateEmailSettingsForSending(settings) {
  const errors = [];
  if (!settings?.resendApiKeyEnc) errors.push('Chưa cấu hình Resend API key.');
  if (!str(settings?.senderName, 120)) errors.push('Cần nhập Sender Name.');
  if (!isEmail(settings?.senderEmail)) errors.push('Sender Email không hợp lệ.');
  if (!Array.isArray(settings?.recipientEmails) || !settings.recipientEmails.length) errors.push('Cần ít nhất một Recipient Email.');
  if (!str(settings?.subjectTemplate, 300)) errors.push('Cần nhập Email Subject.');
  if (!str(settings?.templateHtml, 30000)) errors.push('Cần nhập Email Template.');
  else {
    for (const key of LEAD_REQUIRED_EMAIL_PLACEHOLDERS) {
      if (!new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`).test(settings.templateHtml)) errors.push(`Email Template thiếu placeholder {{${key}}}.`);
    }
  }
  return errors;
}

function emailSettingsRowToRaw(row) {
  if (row) return {
    resendApiKeyEnc: row.resend_api_key_enc || null, keyLast4: row.key_last4 || null,
    senderName: row.sender_name || '', senderEmail: row.sender_email || '',
    recipientEmails: parseJson(row.recipient_emails_json, []), ccEmails: parseJson(row.cc_emails_json, []), bccEmails: parseJson(row.bcc_emails_json, []),
    subjectTemplate: row.subject_template || '', templateHtml: row.template_html || '',
    lastTestStatus: row.last_test_status || 'never', lastTestAt: row.last_test_at || null, lastTestMessage: row.last_test_message || null,
    updatedAt: row.updated_at || null
  };
  const d = defaultEmailNotificationSettings();
  return { resendApiKeyEnc: null, keyLast4: null, ...d, lastTestStatus: 'never', lastTestAt: null, lastTestMessage: null, updatedAt: null };
}

export function getLeadEmailSettingsRaw(botId) {
  return emailSettingsRowToRaw(db.prepare('SELECT * FROM lead_email_settings WHERE bot_id = ?').get(botId));
}

export function publicLeadEmailSettings(botId) {
  const raw = getLeadEmailSettingsRaw(botId);
  return {
    hasApiKey: Boolean(raw.resendApiKeyEnc), apiKeyLast4: raw.keyLast4 || null,
    senderName: raw.senderName, senderEmail: raw.senderEmail, recipientEmails: raw.recipientEmails,
    ccEmails: raw.ccEmails, bccEmails: raw.bccEmails, subjectTemplate: raw.subjectTemplate, templateHtml: raw.templateHtml,
    configured: Boolean(raw.resendApiKeyEnc && raw.senderName && isEmail(raw.senderEmail) && raw.recipientEmails.length && raw.subjectTemplate && raw.templateHtml),
    lastTestStatus: raw.lastTestStatus, lastTestAt: raw.lastTestAt, lastTestMessage: raw.lastTestMessage, updatedAt: raw.updatedAt
  };
}

export function saveLeadEmailSettings(botId, input = {}) {
  const current = getLeadEmailSettingsRaw(botId);
  const has = key => Object.hasOwn(input || {}, key);
  const senderName = has('senderName') ? str(input.senderName, 120).replace(/[<>\r\n]/g, '') : current.senderName;
  const senderEmail = has('senderEmail') ? emailValue(input.senderEmail) : current.senderEmail;
  const recipientEmails = has('recipientEmails') ? normalizeEmailList(input.recipientEmails) : current.recipientEmails;
  const ccEmails = has('ccEmails') ? normalizeEmailList(input.ccEmails) : current.ccEmails;
  const bccEmails = has('bccEmails') ? normalizeEmailList(input.bccEmails) : current.bccEmails;
  const subjectTemplate = has('subjectTemplate') ? str(input.subjectTemplate, 300).replace(/[\r\n]+/g, ' ') : current.subjectTemplate;
  const templateHtml = has('templateHtml') ? str(input.templateHtml, 30000) : current.templateHtml;
  if (!senderName) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Cần nhập Sender Name.');
  if (!isEmail(senderEmail)) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Sender Email không hợp lệ.');
  if (!recipientEmails.length) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Cần ít nhất một Recipient Email.');
  if (recipientEmails.length > 20 || ccEmails.length > 20 || bccEmails.length > 20) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Mỗi nhóm email nhận tối đa 20 địa chỉ.');
  if (!subjectTemplate) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Cần nhập Email Subject.');
  if (!templateHtml) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Cần nhập Email Template.');
  for (const key of LEAD_REQUIRED_EMAIL_PLACEHOLDERS) {
    if (!new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`).test(templateHtml)) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', `Email Template phải có placeholder {{${key}}}.`);
  }
  if (/<\s*script\b/i.test(templateHtml)) throw new ApiError(400, 'INVALID_EMAIL_SETTINGS', 'Email Template không được chứa thẻ script.');
  let resendApiKeyEnc = current.resendApiKeyEnc;
  let keyLast4 = current.keyLast4;
  if (input?.clearApiKey === true) { resendApiKeyEnc = null; keyLast4 = null; }
  if (typeof input?.apiKey === 'string' && input.apiKey.trim()) {
    const key = input.apiKey.trim();
    if (key.length < 8 || key.length > 500 || /[\s\x00-\x1f]/.test(key)) throw new ApiError(400, 'INVALID_RESEND_API_KEY', 'Resend API key không hợp lệ.');
    resendApiKeyEnc = encryptSecret(key); keyLast4 = key.slice(-4);
  }
  if (!resendApiKeyEnc) throw new ApiError(400, 'INVALID_RESEND_API_KEY', 'Cần nhập Resend API key.');
  const t = nowIso();
  db.prepare(`INSERT INTO lead_email_settings(bot_id, resend_api_key_enc, key_last4, sender_name, sender_email,
      recipient_emails_json, cc_emails_json, bcc_emails_json, subject_template, template_html, last_test_status, last_test_at, last_test_message, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'never', NULL, NULL, ?)
    ON CONFLICT(bot_id) DO UPDATE SET resend_api_key_enc = excluded.resend_api_key_enc, key_last4 = excluded.key_last4,
      sender_name = excluded.sender_name, sender_email = excluded.sender_email, recipient_emails_json = excluded.recipient_emails_json,
      cc_emails_json = excluded.cc_emails_json, bcc_emails_json = excluded.bcc_emails_json, subject_template = excluded.subject_template,
      template_html = excluded.template_html, last_test_status = 'never', last_test_at = NULL, last_test_message = NULL, updated_at = excluded.updated_at`)
    .run(botId, resendApiKeyEnc, keyLast4, senderName, senderEmail, JSON.stringify(recipientEmails), JSON.stringify(ccEmails), JSON.stringify(bccEmails), subjectTemplate, templateHtml, t);
  return publicLeadEmailSettings(botId);
}

function sampleLeadData(fields) {
  const data = {};
  for (const field of fields || []) {
    if (!field.enabled) continue;
    if (field.type === 'text') data[field.id] = field.id === 'full_name' ? 'Khách hàng thử nghiệm' : 'Giá trị thử nghiệm';
    else if (field.type === 'phone') data[field.id] = '0912345678';
    else if (field.type === 'email') data[field.id] = 'khach-hang-thu@example.com';
    else if (field.type === 'textarea') data[field.id] = 'Nội dung khách muốn được tư vấn (dữ liệu thử nghiệm).';
    else if (field.type === 'number') data[field.id] = '2';
    else if (field.type === 'date') data[field.id] = new Date().toISOString().slice(0, 10);
    else if (field.options?.length) data[field.id] = field.type === 'checkbox' ? [field.options[0].id] : field.options[0].id;
  }
  return data;
}

export async function sendTestLeadEmail(botId, draftConfig) {
  const raw = getLeadEmailSettingsRaw(botId);
  const t = nowIso();
  const errors = validateEmailSettingsForSending(raw);
  const fail = (code, message) => {
    db.prepare(`INSERT INTO lead_email_settings(bot_id, subject_template, template_html, last_test_status, last_test_at, last_test_message, updated_at)
      VALUES (?, ?, ?, 'failed', ?, ?, ?) ON CONFLICT(bot_id) DO UPDATE SET last_test_status = 'failed', last_test_at = excluded.last_test_at,
      last_test_message = excluded.last_test_message`)
      .run(botId, raw.subjectTemplate || defaultEmailNotificationSettings().subjectTemplate, raw.templateHtml || defaultEmailNotificationSettings().templateHtml, t, message, t);
    return { ok: false, error: { code, message }, testedAt: t };
  };
  if (errors.length) return fail('EMAIL_NOT_CONFIGURED', errors[0]);
  let test;
  try {
    const cfg = normalizeLeadCaptureConfig(draftConfig?.leadCapture || defaultLeadCaptureConfig());
    const fields = cfg.fields.filter(field => field.enabled);
    const validation = validateLeadValues(fields, sampleLeadData(fields));
    const snapshots = validation.snapshots.length ? validation.snapshots : fields.map(field => ({ id: field.id, type: field.type, label: field.label, value: '', displayValue: '—' }));
    const rendered = renderLeadEmail({
      subjectTemplate: raw.subjectTemplate, templateHtml: raw.templateHtml, fields: snapshots,
      leadCode: 'TEST-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + randomToken(3).slice(0, 6).toUpperCase(),
      submittedAt: formatLeadTime(t), consentStatus: 'Đã đồng ý xử lý dữ liệu cá nhân', consentVersion: `BẢN THỬ NGHIỆM (v${draftConfig?.publishedVersion || 'nháp'})`,
      consentAcceptedAt: formatLeadTime(t), controllerName: cfg.privacy.controllerName || 'Doanh nghiệp (email thử nghiệm)',
      privacyEmail: cfg.privacy.contactEmail || '', adminUrl: `${config.publicBaseUrl || ''}/admin/bots/${botId}/lead-capture`
    });
    test = await sendResendEmail(raw, {
      from: `${raw.senderName} <${raw.senderEmail}>`, to: raw.recipientEmails, cc: raw.ccEmails, bcc: raw.bccEmails,
      subject: `[TEST] ${rendered.subject}`.slice(0, 300),
      html: `<div style="padding:10px 14px;background:#fff7e6;border:1px solid #f2c46d;font-family:Arial,sans-serif;font-size:13px;">Đây là email thử nghiệm gửi từ Chat Studio. Thông tin bên dưới chỉ là dữ liệu mẫu, không phải khách hàng thật.</div>${rendered.html}`
    }, `lead-email-test/${botId}/${sha256(JSON.stringify([raw.recipientEmails, raw.senderEmail, rendered.subject, rendered.html])).slice(0, 24)}`);
    const message = `Đã gửi email thử đến ${raw.recipientEmails.length} người nhận (${raw.recipientEmails.join(', ')}).${test.id ? ` Resend ID: ${test.id}` : ''}`;
    db.prepare(`UPDATE lead_email_settings SET last_test_status = 'success', last_test_at = ?, last_test_message = ? WHERE bot_id = ?`).run(t, message.slice(0, 500), botId);
    return { ok: true, messageId: test.id || null, testedAt: t, recipientCount: raw.recipientEmails.length, message };
  } catch (error) {
    const friendly = normalizeLeadEmailError(error);
    return fail(friendly.code, `${friendly.message}`.slice(0, 400));
  }
}

function resendAuthHeader(apiKey) { return { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }; }

async function sendResendEmail(settings, message, idempotencyKey) {
  let apiKey;
  try { apiKey = decryptSecret(settings.resendApiKeyEnc); } catch { throw new LeadEmailError('RESEND_KEY_DECRYPT', 'Không giải mã được Resend API key đã lưu. Hãy nhập lại key.'); }
  if (!apiKey) throw new LeadEmailError('EMAIL_NOT_CONFIGURED', 'Chưa cấu hình Resend API key.');
  const base = String(config.resendApiBaseUrl || 'https://api.resend.com').replace(/\/+$/, '');
  const payload = { from: message.from, to: message.to, subject: message.subject, html: message.html };
  if (message.cc?.length) payload.cc = message.cc;
  if (message.bcc?.length) payload.bcc = message.bcc;
  let response;
  try {
    response = await fetch(`${base}/emails`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(config.leadEmailTimeoutMs),
      headers: { ...resendAuthHeader(apiKey), 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(payload)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new LeadEmailError('RESEND_TIMEOUT', 'Resend không phản hồi kịp. Email sẽ được gửi lại tự động.', { retryable: true });
    throw new LeadEmailError('RESEND_NETWORK', 'Không kết nối được tới Resend. Email sẽ được gửi lại tự động.', { retryable: true });
  }
  const bodyText = await response.text().catch(() => '');
  let data = null; try { data = JSON.parse(bodyText || 'null'); } catch {}
  if (!response.ok) {
    const detail = data?.message || data?.error?.message || data?.error || bodyText;
    const messageText = sanitizeErrorMessage(detail || `HTTP ${response.status}`, 300);
    const code = response.status === 401 || response.status === 403 ? 'RESEND_KEY_INVALID' : response.status === 429 ? 'RESEND_RATE_LIMIT' : `RESEND_HTTP_${response.status}`;
    throw new LeadEmailError(code, `Resend từ chối gửi email (HTTP ${response.status}): ${messageText}`, { httpStatus: response.status, retryable: response.status === 429 || response.status >= 500 });
  }
  return { id: typeof data?.id === 'string' ? data.id : typeof data?.data?.id === 'string' ? data.data.id : null };
}

function normalizeLeadEmailError(error) {
  if (error instanceof LeadEmailError) return { code: error.code, message: error.message, retryable: error.retryable };
  return { code: 'EMAIL_ERROR', message: sanitizeErrorMessage(error?.message || 'Không gửi được email thông báo.', 300), retryable: false };
}

function nextLeadEmailAttempt(attempts) {
  if (attempts >= config.leadEmailMaxAttempts) return null;
  const seconds = Math.min(config.leadEmailRetryMaxSeconds, config.leadEmailRetryBaseSeconds * (2 ** Math.max(0, attempts - 1)));
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export async function attemptLeadEmail(leadId, { manual = false } = {}) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return { ok: false, code: 'LEAD_NOT_FOUND' };
  if (lead.email_status === 'sent') return { ok: true, alreadySent: true, messageId: lead.resend_message_id || null };
  const now = nowIso();
  const lease = new Date(Date.now() + config.leadEmailTimeoutMs + 5000).toISOString();
  const claim = db.prepare(`UPDATE leads SET email_status = 'pending', email_attempts = email_attempts + 1,
      email_last_attempt_at = ?, email_next_attempt_at = ?, updated_at = ?
    WHERE id = ? AND email_status IN ('pending','failed') AND (email_next_attempt_at IS NOT NULL AND email_next_attempt_at <= ? OR ? = 1)`)
    .run(now, lease, now, leadId, now, manual ? 1 : 0);
  if (!claim.changes) return { ok: true, skipped: true, reason: 'NOT_DUE' };
  const attempt = db.prepare('SELECT email_attempts FROM leads WHERE id = ?').get(leadId)?.email_attempts || 1;
  try {
    const settings = getLeadEmailSettingsRaw(lead.bot_id);
    const errors = validateEmailSettingsForSending(settings);
    if (errors.length) throw new LeadEmailError('EMAIL_NOT_CONFIGURED', errors[0]);
    const consent = db.prepare('SELECT * FROM lead_consent_versions WHERE id = ?').get(lead.consent_version_id);
    const fields = parseJson(lead.fields_json, []);
    const rendered = renderLeadEmail({
      subjectTemplate: settings.subjectTemplate, templateHtml: settings.templateHtml, fields,
      leadCode: lead.lead_code, submittedAt: formatLeadTime(lead.created_at),
      consentStatus: 'Đã đồng ý xử lý dữ liệu cá nhân', consentVersion: `v${lead.consent_version}`,
      consentAcceptedAt: formatLeadTime(lead.consent_accepted_at), controllerName: lead.controller_name,
      privacyEmail: consent?.contact_email || '', adminUrl: `${config.publicBaseUrl || ''}/admin/leads?botId=${lead.bot_id}&lead=${lead.id}`
    });
    const mail = {
      from: `${settings.senderName} <${settings.senderEmail}>`, to: settings.recipientEmails,
      cc: settings.ccEmails, bcc: settings.bccEmails, subject: rendered.subject, html: rendered.html
    };
    const idempotencyKey = `lead-email/${lead.id}/${sha256(JSON.stringify({ ...mail, __consent: lead.consent_version })).slice(0, 24)}`;
    const sent = await sendResendEmail(settings, mail, idempotencyKey);
    const t = nowIso();
    db.prepare(`UPDATE leads SET email_status = 'sent', email_sent_at = ?, email_next_attempt_at = NULL, email_last_error = NULL,
      resend_message_id = ?, updated_at = ? WHERE id = ?`).run(t, sent.id || null, t, leadId);
    return { ok: true, sent: true, messageId: sent.id || null };
  } catch (error) {
    const friendly = normalizeLeadEmailError(error);
    const nextAt = nextLeadEmailAttempt(attempt);
    const t = nowIso();
    db.prepare(`UPDATE leads SET email_status = 'failed', email_last_error = ?, email_next_attempt_at = ?, updated_at = ? WHERE id = ?`)
      .run(`${friendly.code}: ${friendly.message}`.slice(0, 500), nextAt, t, leadId);
    return { ok: false, sent: false, code: friendly.code, message: friendly.message, nextAttemptAt: nextAt };
  }
}

export async function retryLeadEmailNow(leadId) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return { ok: false, code: 'LEAD_NOT_FOUND' };
  if (lead.email_status === 'sent') return { ok: false, code: 'EMAIL_ALREADY_SENT', message: 'Email thông báo đã được gửi thành công.' };
  return attemptLeadEmail(leadId, { manual: true });
}

export async function processLeadEmailRetries(limit = 20) {
  const now = nowIso();
  const rows = db.prepare(`SELECT id FROM leads WHERE email_status IN ('pending','failed') AND email_next_attempt_at IS NOT NULL
    AND email_next_attempt_at <= ? AND email_attempts < ? ORDER BY email_next_attempt_at ASC LIMIT ?`)
    .all(now, config.leadEmailMaxAttempts, limit);
  let sent = 0, failed = 0, skipped = 0;
  for (const row of rows) {
    const result = await attemptLeadEmail(row.id);
    if (result.sent) sent++; else if (result.skipped) skipped++; else failed++;
  }
  return { checked: rows.length, sent, failed, skipped };
}

export function findLeadBySubmission(botId, submissionId) {
  return db.prepare('SELECT * FROM leads WHERE bot_id = ? AND submission_id = ?').get(botId, submissionId) || null;
}

export function getLeadRow(leadId) {
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId) || null;
}

export function createLeadSubmission({ botId, consentVersion, submissionId, values, snapshots, createdAt = nowIso() }) {
  const existing = findLeadBySubmission(botId, submissionId);
  if (existing) return existing;
  const created = createdAt;
  const expires = new Date(new Date(created).getTime() + Number(consentVersion.retention_days || 90) * 86400000).toISOString();
  const datePart = created.slice(0, 10).replace(/-/g, '');
  let leadCode = '';
  for (let i = 0; i < 5; i++) {
    const candidate = `LD-${datePart}-${newId().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    if (!db.prepare('SELECT 1 FROM leads WHERE lead_code = ?').get(candidate)) { leadCode = candidate; break; }
  }
  if (!leadCode) throw new ApiError(500, 'LEAD_CODE_FAILED', 'Không thể tạo mã yêu cầu tư vấn.');
  const id = newId();
  transaction(() => {
    db.prepare(`INSERT INTO leads(id, lead_code, bot_id, submission_id, fields_json, status, note, email_status, email_attempts,
        email_last_attempt_at, email_sent_at, email_next_attempt_at, email_last_error, resend_message_id, consent_version_id,
        consent_version, consent_accepted, consent_accepted_at, consent_text, consent_checkbox_label, consent_title,
        controller_name, retention_days, created_at, updated_at, expires_at)
      VALUES (?, ?, ?, ?, ?, 'new', '', 'pending', 0, NULL, NULL, ?, NULL, NULL, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, leadCode, botId, submissionId, JSON.stringify(snapshots || []), created, consentVersion.id, Number(consentVersion.version),
        created, consentVersion.text, consentVersion.checkbox_label, consentVersion.title, consentVersion.controller_name,
        Number(consentVersion.retention_days), created, created, expires);
  });
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
}

export function purgeExpiredLeads(botId = null) {
  const t = nowIso();
  const result = botId
    ? db.prepare('DELETE FROM leads WHERE bot_id = ? AND expires_at <= ?').run(botId, t)
    : db.prepare('DELETE FROM leads WHERE expires_at <= ?').run(t);
  if (result.changes) audit({ botId: botId || null, action: 'leads.purge_expired', entityType: 'leads', entityId: botId, details: { deleted: result.changes } });
  return Number(result.changes || 0);
}

export function leadStatusIsValid(status) { return LEAD_STATUSES.includes(status); }
export function leadEmailStatusIsValid(status) { return LEAD_EMAIL_STATUSES.includes(status); }
