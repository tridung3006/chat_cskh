// Pure Lead Capture rules shared by server validation, Admin builder and widget.
// All customer-facing copy lives in the bot config or defaults editable in Admin.

export const LEAD_FIELD_TYPES = ['text', 'phone', 'email', 'textarea', 'select', 'radio', 'checkbox', 'date', 'number'];
export const LEAD_CHOICE_TYPES = ['select', 'radio', 'checkbox'];
export const LEAD_FIELD_TYPE_LABELS = {
  text: 'Text', phone: 'Phone', email: 'Email', textarea: 'Textarea', select: 'Dropdown',
  radio: 'Radio', checkbox: 'Checkbox', date: 'Date', number: 'Number'
};
export const LEAD_STATUSES = ['new', 'contacted', 'in_progress', 'completed'];
export const LEAD_EMAIL_STATUSES = ['pending', 'sent', 'failed'];

export const LEAD_REQUIRED_EMAIL_PLACEHOLDERS = ['leadCode', 'submittedAt', 'fieldsTable', 'consentStatus', 'consentVersion', 'adminUrl'];
export const LEAD_EMAIL_PLACEHOLDERS = [...LEAD_REQUIRED_EMAIL_PLACEHOLDERS, 'consentAcceptedAt', 'controllerName', 'privacyEmail'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const makeId = prefix => `${prefix}_${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`}`;
const clean = (value, max = 500) => typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';
const cleanMultiline = (value, max = 30000) => typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';
const clampInt = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};
const bool = (value, fallback = false) => typeof value === 'boolean' ? value : fallback;
const uniqueEmails = values => [...new Set((Array.isArray(values) ? values : []).map(v => clean(v, 254).toLowerCase()).filter(v => EMAIL_RE.test(v)))];

export function newLeadId(prefix = 'field') { return makeId(prefix); }
export function newLeadOption(label = '') { return { id: newLeadId('opt'), label: clean(label, 120) }; }

export function newLeadField(type = 'text') {
  const safeType = LEAD_FIELD_TYPES.includes(type) ? type : 'text';
  return {
    id: newLeadId('field'), type: safeType, label: '', placeholder: '', required: false,
    helpText: '', enabled: true, options: LEAD_CHOICE_TYPES.includes(safeType) ? [newLeadOption('Lựa chọn 1')] : []
  };
}

function defaultLeadFields() {
  const selectOption = (id, label) => ({ id, label });
  return [
    { id: 'full_name', type: 'text', label: 'Họ và tên', placeholder: 'Ví dụ: Nguyễn Văn An', required: true, helpText: '', enabled: true, options: [] },
    { id: 'phone', type: 'phone', label: 'Số điện thoại', placeholder: 'Ví dụ: 0912 345 678', required: true, helpText: '', enabled: true, options: [] },
    { id: 'email', type: 'email', label: 'Email', placeholder: 'Ví dụ: ban@example.com', required: false, helpText: '', enabled: true, options: [] },
    { id: 'note', type: 'textarea', label: 'Nội dung cần tư vấn', placeholder: 'Bạn cần được tư vấn về nội dung gì?', required: false, helpText: 'Mô tả ngắn nhu cầu để nhân viên tư vấn chuẩn bị thông tin phù hợp.', enabled: true, options: [] },
    { id: 'topic', type: 'select', label: 'Chủ đề cần tư vấn', placeholder: 'Chọn chủ đề cần tư vấn', required: false, helpText: '', enabled: false, options: [selectOption('product', 'Sản phẩm'), selectOption('service', 'Dịch vụ'), selectOption('other', 'Nội dung khác')] },
    { id: 'contact_method', type: 'radio', label: 'Phương thức liên hệ mong muốn', placeholder: '', required: false, helpText: 'Chọn cách bạn muốn được liên hệ.', enabled: false, options: [selectOption('call', 'Gọi điện'), selectOption('mail', 'Nhắn email'), selectOption('zalo', 'Zalo')] },
    { id: 'needs', type: 'checkbox', label: 'Nhu cầu của khách hàng', placeholder: '', required: false, helpText: 'Có thể chọn nhiều nhu cầu.', enabled: false, options: [selectOption('advice', 'Cần tư vấn'), selectOption('quote', 'Cần báo giá'), selectOption('callback', 'Mong được gọi lại')] },
    { id: 'contact_date', type: 'date', label: 'Ngày mong muốn được liên hệ', placeholder: '', required: false, helpText: '', enabled: false, options: [] },
    { id: 'quantity', type: 'number', label: 'Số lượng sản phẩm', placeholder: 'Ví dụ: 2', required: false, helpText: '', enabled: false, options: [] }
  ];
}

export function defaultLeadCaptureConfig() {
  const config = {
    enabled: false,
    buttonText: 'Để lại thông tin tư vấn',
    title: 'Để lại thông tin để được tư vấn',
    description: 'Vui lòng điền thông tin bên dưới. Chúng tôi sẽ liên hệ tư vấn theo thông tin bạn cung cấp.',
    submitText: 'Gửi thông tin',
    successMessage: 'Cảm ơn bạn! Chúng tôi đã nhận được thông tin và sẽ liên hệ tư vấn trong thời gian sớm nhất.',
    fields: defaultLeadFields(),
    consentApproved: false,
    privacy: { controllerName: '', privacyPolicyUrl: '', contactName: '', contactEmail: '', contactPhone: '', retentionDays: 90 },
    consent: { title: '', text: '', checkboxLabel: '' }
  };
  const generated = buildDefaultConsentContent(config, { recipientEmails: [], ccEmails: [], bccEmails: [] });
  config.consent = { title: generated.title, text: generated.text, checkboxLabel: generated.checkboxLabel };
  return config;
}

function normalizeOptions(rawOptions) {
  const seen = new Set();
  const result = [];
  for (const option of Array.isArray(rawOptions) ? rawOptions.slice(0, 40) : []) {
    const savedId = clean(option?.id, 80);
    const id = /^[A-Za-z0-9_-]+$/.test(savedId) && !seen.has(savedId) ? savedId : newLeadId('opt');
    const label = clean(option?.label, 120);
    if (!label) continue;
    seen.add(id);
    result.push({ id, label });
  }
  return result;
}

export function normalizeLeadCaptureConfig(raw, base = defaultLeadCaptureConfig()) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const b = base && typeof base === 'object' ? base : defaultLeadCaptureConfig();
  const sourceFields = Array.isArray(src.fields) ? src.fields.slice(0, 30) : (Array.isArray(b.fields) ? b.fields : []);
  const seenIds = new Set();
  const fields = [];
  for (const rawField of sourceFields) {
    if (!rawField || typeof rawField !== 'object') continue;
    const savedId = clean(rawField.id, 80);
    const id = /^[A-Za-z0-9_-]+$/.test(savedId) && !seenIds.has(savedId) ? savedId : newLeadId('field');
    seenIds.add(id);
    const type = LEAD_FIELD_TYPES.includes(rawField.type) ? rawField.type : 'text';
    fields.push({
      id, type, label: clean(rawField.label, 120), placeholder: clean(rawField.placeholder, 200),
      required: bool(rawField.required, false), helpText: clean(rawField.helpText, 500),
      enabled: bool(rawField.enabled, true),
      options: LEAD_CHOICE_TYPES.includes(type) ? normalizeOptions(rawField.options) : []
    });
  }
  const bp = b.privacy && typeof b.privacy === 'object' ? b.privacy : {};
  const sp = src.privacy && typeof src.privacy === 'object' ? src.privacy : {};
  const privacy = {
    controllerName: clean(sp.controllerName ?? bp.controllerName, 200),
    privacyPolicyUrl: clean(sp.privacyPolicyUrl ?? bp.privacyPolicyUrl, 1000),
    contactName: clean(sp.contactName ?? bp.contactName, 150),
    contactEmail: clean(sp.contactEmail ?? bp.contactEmail, 254).toLowerCase(),
    contactPhone: clean(sp.contactPhone ?? bp.contactPhone, 40),
    retentionDays: clampInt(sp.retentionDays ?? bp.retentionDays, 1, 3650, 90)
  };
  const bc = b.consent && typeof b.consent === 'object' ? b.consent : {};
  const sc = src.consent && typeof src.consent === 'object' ? src.consent : {};
  const consent = {
    title: clean(sc.title ?? bc.title, 200),
    text: cleanMultiline(sc.text ?? bc.text, 30000),
    checkboxLabel: clean(sc.checkboxLabel ?? bc.checkboxLabel, 500)
  };
  const pick = (key, max) => clean(src[key] ?? b[key], max);
  return {
    enabled: bool(src.enabled, bool(b.enabled, false)),
    buttonText: pick('buttonText', 80) || b.buttonText,
    title: pick('title', 120) || b.title,
    description: clean(src.description ?? b.description, 1000),
    submitText: pick('submitText', 80) || b.submitText,
    successMessage: pick('successMessage', 1000) || b.successMessage,
    fields,
    consentApproved: bool(src.consentApproved, bool(b.consentApproved, false)),
    privacy,
    consent
  };
}

export function publicLeadCaptureConfig(raw, { version = 0 } = {}) {
  const normalized = normalizeLeadCaptureConfig(raw);
  if (!normalized.enabled) return { enabled: false };
  return {
    enabled: true, version,
    buttonText: normalized.buttonText, title: normalized.title, description: normalized.description,
    submitText: normalized.submitText, successMessage: normalized.successMessage,
    fields: normalized.fields.filter(field => field.enabled).map(field => ({
      id: field.id, type: field.type, label: field.label, placeholder: field.placeholder, required: field.required,
      helpText: field.helpText, options: field.options.map(option => ({ id: option.id, label: option.label }))
    })),
    consent: { title: normalized.consent.title, text: normalized.consent.text, checkboxLabel: normalized.consent.checkboxLabel },
    privacyPolicyUrl: normalized.privacy.privacyPolicyUrl, controllerName: normalized.privacy.controllerName
  };
}

export function optionLabel(field, id) {
  return (field?.options || []).find(option => option.id === id)?.label || '';
}

export function displayLeadValue(field, value) {
  if (field?.type === 'checkbox') {
    const list = Array.isArray(value) ? value : [];
    return list.map(id => optionLabel(field, id)).filter(Boolean).join(', ') || '—';
  }
  if (field?.type === 'select' || field?.type === 'radio') return optionLabel(field, String(value ?? '')) || '—';
  return String(value ?? '').trim() || '—';
}

export function validateLeadValues(fields, data) {
  const errors = {};
  const values = {};
  const snapshots = [];
  const source = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  for (const field of Array.isArray(fields) ? fields : []) {
    // Public widget config only includes enabled fields (and omits the enabled flag);
    // internal Admin config uses enabled=false to keep a disabled field in the builder.
    if (!field || field.enabled === false) continue;
    const label = field.label || 'Trường thông tin';
    const raw = source[field.id];
    if (field.type === 'checkbox') {
      const allowed = new Set((field.options || []).map(option => option.id));
      let selected = Array.isArray(raw) ? raw.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean) : [];
      selected = [...new Set(selected)];
      if (selected.some(value => !allowed.has(value))) errors[field.id] = 'Lựa chọn không hợp lệ.';
      else if (field.required && !selected.length) errors[field.id] = `Vui lòng chọn ${label}.`;
      values[field.id] = selected;
      snapshots.push({ id: field.id, type: field.type, label, value: selected, displayValue: displayLeadValue(field, selected) });
      continue;
    }
    let value = raw === null || raw === undefined ? '' : String(raw).replace(/\0/g, '').trim();
    const max = { text: 300, phone: 40, email: 254, textarea: 5000, select: 80, radio: 80, date: 10, number: 40 }[field.type] || 300;
    if (value.length > max) errors[field.id] = `${label} quá dài.`;
    if (!value) {
      if (field.required) errors[field.id] = ['select', 'radio'].includes(field.type) ? `Vui lòng chọn ${label}.` : `Vui lòng nhập ${label}.`;
    } else if (!errors[field.id]) {
      if (field.type === 'email' && !EMAIL_RE.test(value)) errors[field.id] = 'Địa chỉ email không hợp lệ.';
      else if (field.type === 'phone') {
        const digits = value.replace(/\D/g, '');
        if (!/^\+?[0-9\s().-]+$/.test(value) || digits.length < 8 || digits.length > 15) errors[field.id] = 'Số điện thoại không hợp lệ.';
      } else if (field.type === 'date') {
        const parsed = new Date(`${value}T00:00:00Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) errors[field.id] = 'Ngày không hợp lệ.';
      } else if (field.type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n) || Math.abs(n) > 1_000_000_000_000) errors[field.id] = 'Số lượng không hợp lệ.';
        else value = String(n);
      } else if (['select', 'radio'].includes(field.type) && !(field.options || []).some(option => option.id === value)) {
        errors[field.id] = 'Lựa chọn không hợp lệ.';
      }
    }
    values[field.id] = value;
    snapshots.push({ id: field.id, type: field.type, label, value, displayValue: displayLeadValue(field, value) });
  }
  return { ok: Object.keys(errors).length === 0, errors, values, snapshots };
}

export function validateLeadCaptureForPublish(raw, { hasAi = true } = {}) {
  const cfg = normalizeLeadCaptureConfig(raw);
  if (!cfg.enabled) return [];
  const errors = [];
  if (!hasAi) errors.push('Lead Capture chỉ hoạt động khi chatbot có kênh AI Chat đang bật (không dùng Contact Only).');
  const active = cfg.fields.filter(field => field.enabled);
  if (!active.length) errors.push('Cần bật ít nhất một trường để khách hàng để lại thông tin.');
  for (const field of active) {
    if (!field.label) errors.push(`Trường “${LEAD_FIELD_TYPE_LABELS[field.type] || field.type}” chưa có tên hiển thị.`);
    if (LEAD_CHOICE_TYPES.includes(field.type) && !field.options.some(option => option.label)) errors.push(`Trường “${field.label || LEAD_FIELD_TYPE_LABELS[field.type]}” cần ít nhất một lựa chọn.`);
  }
  if (!cfg.title) errors.push('Cần nhập tiêu đề form.');
  if (!cfg.buttonText) errors.push('Cần nhập nội dung button mở form.');
  if (!cfg.submitText) errors.push('Cần nhập nội dung button gửi thông tin.');
  if (!cfg.successMessage) errors.push('Cần nhập thông báo sau khi gửi thành công.');
  const privacy = cfg.privacy;
  if (privacy.controllerName.length < 2) errors.push('Cần nhập tên doanh nghiệp / bên kiểm soát dữ liệu cá nhân.');
  try {
    const url = new URL(privacy.privacyPolicyUrl);
    if (!['http:', 'https:'].includes(url.protocol)) errors.push('URL chính sách bảo mật phải là địa chỉ http(s) hợp lệ.');
  } catch { errors.push('Cần nhập URL chính sách bảo mật hợp lệ.'); }
  if (!EMAIL_RE.test(privacy.contactEmail)) errors.push('Cần nhập email tiếp nhận yêu cầu liên quan đến dữ liệu cá nhân.');
  if (!privacy.contactName) errors.push('Cần nhập tên bộ phận hoặc người phụ trách bảo vệ dữ liệu cá nhân.');
  if (!Number.isInteger(privacy.retentionDays) || privacy.retentionDays < 1 || privacy.retentionDays > 3650) errors.push('Thời gian lưu trữ phải từ 1 đến 3650 ngày.');
  if (!cfg.consentApproved) errors.push('Admin phải rà soát và đánh dấu phê duyệt nội dung đồng ý trước khi bật.');
  if (!cfg.consent.title) errors.push('Cần nhập tiêu đề nội dung đồng ý.');
  if (!cfg.consent.checkboxLabel) errors.push('Cần nhập nhãn checkbox xác nhận đồng ý.');
  if (cfg.consent.text.length < 80) errors.push('Nội dung đồng ý quá ngắn; cần nêu rõ phạm vi, mục đích, quyền và cách liên hệ.');
  if (cfg.consent.text.includes('[Tên doanh nghiệp]') || cfg.consent.text.includes('[URL chính sách bảo mật]')
    || cfg.consent.text.includes('[Tên bộ phận hoặc người phụ trách]') || cfg.consent.text.includes('[Email tiếp nhận yêu cầu]')
    || cfg.consent.text.includes('[Số điện thoại liên hệ]') || cfg.consent.text.includes('[các địa chỉ email nhận thông báo]')
    || cfg.consent.checkboxLabel.includes('[Tên doanh nghiệp]')) {
    errors.push('Nội dung đồng ý còn chỗ trống mẫu; hãy nhập đủ thông tin doanh nghiệp rồi tạo lại nội dung hoặc chỉnh sửa thủ công.');
  }
  return errors;
}

export function buildDefaultConsentContent(leadCapture, emailSettings = {}) {
  const cfg = leadCapture || {};
  const privacy = cfg.privacy || {};
  const fields = (Array.isArray(cfg.fields) ? cfg.fields : []).filter(field => field.enabled && field.label).map(field => field.label);
  const company = clean(privacy.controllerName, 200) || '[Tên doanh nghiệp]';
  const privacyUrl = clean(privacy.privacyPolicyUrl, 1000) || '[URL chính sách bảo mật]';
  const contactName = clean(privacy.contactName, 150) || '[Tên bộ phận hoặc người phụ trách]';
  const contactEmail = clean(privacy.contactEmail, 254) || '[Email tiếp nhận yêu cầu]';
  const contactPhone = clean(privacy.contactPhone, 40);
  const days = clampInt(privacy.retentionDays, 1, 3650, 90);
  const recipients = uniqueEmails([
    ...(Array.isArray(emailSettings.recipientEmails) ? emailSettings.recipientEmails : []),
    ...(Array.isArray(emailSettings.ccEmails) ? emailSettings.ccEmails : []),
    ...(Array.isArray(emailSettings.bccEmails) ? emailSettings.bccEmails : [])
  ]);
  const recipientsText = recipients.length ? recipients.join(', ') : '[các địa chỉ email nhận thông báo]';
  const fieldList = fields.length ? fields.join(', ') : '[các trường thông tin được bật trong biểu mẫu]';
  const phoneText = contactPhone ? `; điện thoại ${contactPhone}` : '';
  const text = [
    'THÔNG BÁO VỀ VIỆC THU THẬP VÀ XỬ LÝ DỮ LIỆU CÁ NHÂN',
    '',
    '1. Bên kiểm soát dữ liệu cá nhân',
    company,
    '',
    '2. Dữ liệu cá nhân được thu thập',
    `Bạn tự nguyện cung cấp các thông tin trong biểu mẫu này, gồm: ${fieldList}.`,
    '',
    '3. Mục đích thu thập và sử dụng dữ liệu',
    `${company} sử dụng các thông tin trên để tiếp nhận, phản hồi và thực hiện yêu cầu tư vấn của bạn; liên hệ theo phương thức bạn chọn và theo dõi việc xử lý yêu cầu đó. Thông tin không được sử dụng để gửi quảng cáo, tiếp thị hoặc cho mục đích khác ngoài mục đích nêu trên.`,
    '',
    '4. Đối tượng được phép tiếp nhận và xử lý dữ liệu',
    `Thông tin được tiếp nhận bởi nhân viên được phân quyền trong hệ thống Chat Studio của ${company}; các địa chỉ email nhận thông báo do ${company} cấu hình (${recipientsText}); và nhà cung cấp dịch vụ gửi email Resend để thực hiện việc gửi email thông báo. Các đối tượng này chỉ xử lý thông tin theo hướng dẫn và phục vụ mục đích nêu trên.`,
    '',
    '5. Thời gian lưu trữ dữ liệu',
    `Thông tin được lưu tối đa ${days} ngày kể từ ngày bạn gửi. Khi hết thời hạn hoặc khi có yêu cầu hợp lệ, thông tin sẽ được xóa, hủy theo quy định, trừ trường hợp pháp luật có quy định khác.`,
    '',
    '6. Quyền của bạn đối với dữ liệu cá nhân',
    'Bạn có quyền được biết về hoạt động xử lý dữ liệu; đồng ý hoặc không đồng ý, yêu cầu rút lại sự đồng ý; xem, chỉnh sửa hoặc yêu cầu chỉnh sửa dữ liệu; yêu cầu cung cấp, xóa hoặc hạn chế xử lý dữ liệu; phản đối xử lý dữ liệu; khiếu nại, tố cáo, khởi kiện và yêu cầu bồi thường thiệt hại theo quy định pháp luật. Việc rút lại sự đồng ý không làm mất hiệu lực đối với việc xử lý đã thực hiện trước thời điểm rút lại.',
    '',
    '7. Phương thức yêu cầu chỉnh sửa, xóa dữ liệu hoặc rút lại sự đồng ý',
    `Bạn có thể gửi yêu cầu bằng văn bản hoặc phương thức điện tử đến ${contactName}, email ${contactEmail}${phoneText}. ${company} sẽ tiếp nhận và thực hiện yêu cầu theo thời hạn quy định của pháp luật.`,
    '',
    '8. Chính sách bảo mật',
    `Chính sách bảo mật của ${company}: ${privacyUrl}`,
    '',
    'Sự đồng ý của bạn có hiệu lực cho đến khi bạn thay đổi hoặc rút lại sự đồng ý, hoặc theo quy định của pháp luật. Việc đồng ý này chỉ áp dụng cho mục đích tư vấn được nêu trên, không bao gồm việc đồng ý nhận quảng cáo hoặc tiếp thị.'
  ].join('\n');
  return {
    title: 'Thông báo thu thập và xử lý dữ liệu cá nhân',
    checkboxLabel: `Tôi đã đọc, hiểu và chủ động đồng ý cho phép ${company} thu thập, xử lý dữ liệu cá nhân của tôi theo nội dung trên.`,
    text
  };
}

export function defaultEmailSubjectTemplate() {
  return 'Có khách hàng mới cần tư vấn – {{leadCode}}';
}

export function defaultEmailTemplateHtml() {
  return [
    '<!doctype html>',
    '<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#172033;">',
    '<div style="max-width:720px;margin:24px auto;padding:24px;background:#ffffff;border:1px solid #e4e9f2;border-radius:8px;">',
    '<h2 style="margin:0 0 16px;font-size:20px;color:#172033;">Có khách hàng mới cần tư vấn</h2>',
    '<p style="margin:0 0 8px;"><strong>Mã yêu cầu:</strong> {{leadCode}}</p>',
    '<p style="margin:0 0 8px;"><strong>Thời gian gửi yêu cầu:</strong> {{submittedAt}}</p>',
    '<p style="margin:0 0 8px;"><strong>Trạng thái đồng ý xử lý dữ liệu cá nhân:</strong> {{consentStatus}}</p>',
    '<p style="margin:0 0 8px;"><strong>Thời điểm đồng ý:</strong> {{consentAcceptedAt}}</p>',
    '<p style="margin:0 0 16px;"><strong>Phiên bản nội dung đồng ý:</strong> {{consentVersion}}</p>',
    '<h3 style="margin:20px 0 8px;font-size:16px;">Thông tin khách hàng đã điền</h3>',
    '{{fieldsTable}}',
    '<p style="margin:20px 0 0;"><a href="{{adminUrl}}" style="display:inline-block;padding:10px 16px;background:#1f4ed8;color:#ffffff;border-radius:6px;text-decoration:none;">Xem chi tiết yêu cầu trong Admin</a></p>',
    '<p style="margin:18px 0 0;font-size:12px;color:#667085;">Email thông báo nội bộ được tạo từ dữ liệu khách hàng gửi trên {{controllerName}}. Liên hệ bảo vệ dữ liệu: {{privacyEmail}}. Không chuyển tiếp email này ra ngoài hoặc dùng cho mục đích tiếp thị.</p>',
    '</div></body></html>'
  ].join('\n');
}

export function defaultEmailNotificationSettings() {
  return {
    senderName: '', senderEmail: '', recipientEmails: [], ccEmails: [], bccEmails: [],
    subjectTemplate: defaultEmailSubjectTemplate(), templateHtml: defaultEmailTemplateHtml()
  };
}

export function escapeLeadHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function buildLeadFieldsTable(fields) {
  const rows = (Array.isArray(fields) ? fields : []).map(field => (
    `<tr><th style="text-align:left;vertical-align:top;padding:8px 10px;border:1px solid #e4e9f2;width:36%;background:#f7f9fc;">${escapeLeadHtml(field.label)}</th>` +
    `<td style="vertical-align:top;padding:8px 10px;border:1px solid #e4e9f2;white-space:pre-wrap;">${escapeLeadHtml(field.displayValue || '—')}</td></tr>`
  ));
  return `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.5;">${rows.join('')}</table>`;
}

function replaceTemplateTokens(template, variables) {
  return String(template || '').replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g, (match, key) => Object.hasOwn(variables, key) ? variables[key] : match);
}

export function renderLeadEmail({ subjectTemplate, templateHtml, fields, leadCode, submittedAt, consentStatus, consentVersion, consentAcceptedAt, controllerName, privacyEmail, adminUrl }) {
  const table = buildLeadFieldsTable(fields);
  const variables = {
    leadCode: escapeLeadHtml(leadCode), submittedAt: escapeLeadHtml(submittedAt),
    fieldsTable: table, consentStatus: escapeLeadHtml(consentStatus), consentVersion: escapeLeadHtml(consentVersion),
    consentAcceptedAt: escapeLeadHtml(consentAcceptedAt), controllerName: escapeLeadHtml(controllerName),
    privacyEmail: escapeLeadHtml(privacyEmail), adminUrl: escapeLeadHtml(adminUrl)
  };
  const plainVariables = { ...variables, fieldsTable: '', adminUrl: String(adminUrl || '') };
  const subject = replaceTemplateTokens(subjectTemplate, plainVariables).replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  return { subject, html: replaceTemplateTokens(templateHtml, variables) };
}

export function makeLeadSubmissionId() {
  return makeId('submission');
}
