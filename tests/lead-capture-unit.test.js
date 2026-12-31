import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAD_FIELD_TYPES, defaultLeadCaptureConfig, normalizeLeadCaptureConfig, publicLeadCaptureConfig,
  newLeadField, newLeadOption, validateLeadValues, validateLeadCaptureForPublish,
  buildDefaultConsentContent, displayLeadValue, renderLeadEmail, defaultEmailSubjectTemplate,
  defaultEmailTemplateHtml, defaultEmailNotificationSettings, escapeLeadHtml, LEAD_EMAIL_PLACEHOLDERS
} from '../shared/lead-capture.js';

function approvedConfig() {
  const cfg = defaultLeadCaptureConfig();
  cfg.enabled = true;
  cfg.fields = cfg.fields.map(field => ({ ...field, enabled: ['full_name', 'phone', 'email', 'note'].includes(field.id) }));
  cfg.privacy = { controllerName: 'Công ty TNHH ABC', privacyPolicyUrl: 'https://abc.example/chinh-sach-bao-mat', contactName: 'Bộ phận Dữ liệu', contactEmail: 'privacy@abc.example', contactPhone: '0909000111', retentionDays: 180 };
  cfg.consent = { ...cfg.consent, ...buildDefaultConsentContent(cfg, { recipientEmails: ['sales@abc.example'], ccEmails: [], bccEmails: [] }), title: cfg.consent.title };
  cfg.consentApproved = true;
  return cfg;
}

test('default Lead Capture is off, includes all field types, editable defaults and AI-drafted consent with no invented company facts', () => {
  const cfg = defaultLeadCaptureConfig();
  assert.equal(cfg.enabled, false); assert.equal(cfg.consentApproved, false);
  assert.equal(cfg.buttonText, 'Để lại thông tin tư vấn');
  assert.deepEqual([...new Set(cfg.fields.map(field => field.type))].sort(), [...LEAD_FIELD_TYPES].sort());
  assert.ok(cfg.fields.find(field => field.id === 'full_name').enabled);
  assert.equal(cfg.consent.text.includes('[Tên doanh nghiệp]'), true, 'unfilled business facts must remain obvious placeholders');
  for (const phrase of ['Bên kiểm soát dữ liệu cá nhân', 'Dữ liệu cá nhân được thu thập', 'Mục đích thu thập và sử dụng dữ liệu', 'Đối tượng được phép tiếp nhận và xử lý dữ liệu', 'Thời gian lưu trữ dữ liệu', 'Quyền của bạn đối với dữ liệu cá nhân', 'Phương thức yêu cầu chỉnh sửa, xóa dữ liệu hoặc rút lại sự đồng ý', 'Chính sách bảo mật', 'không bao gồm việc đồng ý nhận quảng cáo hoặc tiếp thị']) assert.ok(cfg.consent.text.includes(phrase), phrase);
});

test('normalizer preserves editable order/text/options, handles new fields and keeps disabled fields optional', () => {
  const base = defaultLeadCaptureConfig();
  const reordered = [base.fields[4], base.fields[0]];
  const input = { ...base, title: '  Tự vấn riêng  ', fields: [
    { ...reordered[0], id: 'topic', options: [{ id: 'a', label: 'A' }, { id: 'a', label: 'Trùng' }, { id: '', label: 'B' }, { id: 'empty', label: '   ' }], enabled: true },
    { ...base.fields[0], enabled: false },
    newLeadField('checkbox'),
    { type: 'made-up', id: 'bad id', label: 'Custom type', options: [{ label: 'Nope' }] }
  ] };
  const cfg = normalizeLeadCaptureConfig(input, base);
  assert.equal(cfg.title, 'Tự vấn riêng');
  assert.equal(cfg.fields.length, 4);
  assert.equal(cfg.fields[0].id, 'topic');
  assert.equal(cfg.fields[0].options.length, 3, 'blank labels cleaned; colliding IDs get fresh IDs, not dropped data');
  assert.equal(new Set(cfg.fields[0].options.map(option => option.id)).size, 3);
  assert.equal(new Set(cfg.fields.map(field => field.id)).size, 4, 'unique IDs generated');
  assert.equal(cfg.fields[2].type, 'checkbox'); assert.ok(cfg.fields[2].id.startsWith('field_'));
  assert.equal(cfg.fields[3].type, 'text'); assert.ok(cfg.fields[3].id.startsWith('field_'));
  assert.deepEqual(cfg.fields[3].options, [], 'options removed for non-choice field');
  assert.equal(cfg.fields[1].enabled, false, 'disabled field kept for later editing');
  assert.equal(cfg.enabled, base.enabled);
});

test('backend/shared validation covers required, email, phone, date, number, choice and checkbox group; disabled/injected keys never stored', () => {
  const cfg = defaultLeadCaptureConfig();
  cfg.fields = [
    cfg.fields.find(field => field.id === 'full_name'),
    cfg.fields.find(field => field.id === 'phone'),
    cfg.fields.find(field => field.id === 'email'),
    { ...cfg.fields.find(field => field.id === 'contact_date'), enabled: true },
    { ...cfg.fields.find(field => field.id === 'quantity'), enabled: true, required: true },
    { ...cfg.fields.find(field => field.id === 'topic'), enabled: true, required: true },
    { ...cfg.fields.find(field => field.id === 'contact_method'), enabled: true },
    { ...cfg.fields.find(field => field.id === 'needs'), enabled: true, required: true },
    { ...cfg.fields.find(field => field.id === 'note'), enabled: false }
  ];
  const missing = validateLeadValues(cfg.fields, { full_name: 'A', phone: 'abc', email: 'wrong', contact_date: '2026-02-31', quantity: 'NaN', topic: 'not-an-option', needs: ['adv-fake'], extra: 'ignore', note: 'STILL DISABLED' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.phone); assert.ok(missing.errors.email); assert.ok(missing.errors.contact_date);
  assert.ok(missing.errors.quantity); assert.ok(missing.errors.topic); assert.ok(missing.errors.needs);
  assert.equal(missing.values.note, undefined); assert.equal(missing.values.extra, undefined);
  assert.equal(missing.snapshots.some(field => field.id === 'note' || field.id === 'extra'), false);
  const valid = validateLeadValues(cfg.fields, { full_name: ' Nguyễn Văn A ', phone: '+84 (912) 345-678', email: ' A@Example.com ', contact_date: '2026-12-31', quantity: '3.50', topic: 'product', contact_method: 'zalo', needs: ['advice'], note: 'disabled ignored' });
  assert.equal(valid.ok, true, JSON.stringify(valid.errors));
  assert.equal(valid.values.full_name, 'Nguyễn Văn A'); assert.equal(valid.values.quantity, '3.5');
  assert.deepEqual(valid.values.needs, ['advice']);
  assert.equal(valid.values.note, undefined);
  assert.equal(valid.snapshots.find(field => field.id === 'contact_method').displayValue, 'Zalo');
  assert.equal(displayLeadValue(cfg.fields.find(field => field.id === 'needs'), ['advice', 'quote']), 'Cần tư vấn, Cần báo giá');
  const optionalBlank = validateLeadValues([ { id: 'o', type: 'email', label: 'Email phụ', enabled: true, required: false, options: [] } ], {});
  assert.equal(optionalBlank.ok, true); assert.equal(optionalBlank.values.o, '');
});

test('publish gate requires enabled fields, AI channel, company/privacy/contact/retention, approved non-placeholder legal text', () => {
  const good = approvedConfig();
  assert.deepEqual(validateLeadCaptureForPublish(good, { hasAi: true }), []);
  const cases = [
    [{ ...good, consentApproved: false }, { hasAi: true }, /phê duyệt/],
    [{ ...good, enabled: false }, { hasAi: false }, null],
    [good, { hasAi: false }, /kênh AI/],
    [{ ...good, fields: good.fields.map(field => ({ ...field, enabled: false })) }, { hasAi: true }, /ít nhất một trường/],
    [{ ...good, privacy: { ...good.privacy, privacyPolicyUrl: 'javascript:alert(1)' } }, { hasAi: true }, /chính sách bảo mật/],
    [{ ...good, privacy: { ...good.privacy, contactEmail: 'not-an-email' } }, { hasAi: true }, /email tiếp nhận/],
    [{ ...good, consent: { ...good.consent, text: 'Nội dung ngắn' } }, { hasAi: true }, /quá ngắn/],
    [{ ...good, consent: { ...good.consent, text: good.consent.text.replace('Công ty TNHH ABC', '[Tên doanh nghiệp]') } }, { hasAi: true }, /chỗ trống mẫu/]
  ];
  for (const [input, options, expected] of cases) {
    const errors = validateLeadCaptureForPublish(input, options);
    if (expected === null) assert.equal(errors.length, 0); else assert.ok(errors.some(message => expected.test(message)), `${expected}: ${JSON.stringify(errors)}`);
  }
  const noOptions = defaultLeadCaptureConfig();
  noOptions.enabled = true;
  noOptions.fields = [{ ...newLeadField('select'), label: 'Chủ đề', enabled: true, options: [] }];
  assert.ok(validateLeadCaptureForPublish(noOptions, { hasAi: true }).some(message => /lựa chọn/.test(message)));
});

test('consent text is generated from configured controller, enabled fields, recipients, retention, rights and contact; no marketing consent', () => {
  const cfg = approvedConfig();
  const content = buildDefaultConsentContent(cfg, defaultEmailNotificationSettings());
  assert.ok(content.text.includes('Công ty TNHH ABC'));
  assert.ok(content.text.includes('Họ và tên')); assert.ok(content.text.includes('Số điện thoại')); assert.ok(content.text.includes('Nội dung cần tư vấn'));
  assert.ok(!content.text.includes('Chủ đề cần tư vấn'), 'disabled fields are not declared as collected data');
  assert.ok(content.text.includes('privacy@abc.example')); assert.ok(content.text.includes('180 ngày'));
  assert.ok(content.text.includes('https://abc.example/chinh-sach-bao-mat'));
  assert.ok(content.text.includes('khiếu nại, tố cáo, khởi kiện và yêu cầu bồi thường'));
  assert.ok(content.text.includes('không bao gồm việc đồng ý nhận quảng cáo hoặc tiếp thị'));
  assert.ok(content.checkboxLabel.includes('chủ động đồng ý') && content.checkboxLabel.includes('Công ty TNHH ABC'));
  const withRecipients = buildDefaultConsentContent(cfg, { recipientEmails: ['sales@abc.example'], ccEmails: ['cc@abc.example'], bccEmails: [] });
  assert.ok(withRecipients.text.includes('sales@abc.example')); assert.ok(withRecipients.text.includes('cc@abc.example'));
});

test('public config exposes only enabled fields and keeps disabled fields/internal drafts hidden; outputs are derived, not hard-coded', () => {
  const cfg = approvedConfig();
  cfg.fields = [...cfg.fields, { id: 'custom_question', type: 'text', label: 'Mã đơn hàng', required: true, enabled: true, placeholder: 'Nhập mã đơn' }];
  cfg.fields.find(field => field.id === 'email').enabled = false;
  const pub = publicLeadCaptureConfig(cfg, { version: 7 });
  assert.equal(pub.enabled, true); assert.equal(pub.version, 7);
  assert.deepEqual(pub.fields.map(field => field.id), ['full_name', 'phone', 'note', 'custom_question']);
  assert.ok(pub.fields.find(field => field.id === 'custom_question').label === 'Mã đơn hàng');
  assert.equal(JSON.stringify(pub).includes('consentApproved'), false);
  assert.equal(JSON.stringify(pub).includes('contactEmail'), false);
  const publicValidation = validateLeadValues(pub.fields, { full_name: 'An', phone: 'abc', email: '', note: 'x', custom_question: 'DH-1' });
  assert.equal(publicValidation.ok, false);
  assert.ok(publicValidation.errors.phone, 'public fields omit enabled flag but must still validate as enabled');
  assert.equal(publicValidation.values.custom_question, 'DH-1');
  assert.deepEqual(publicLeadCaptureConfig({ enabled: false, title: 'Should not leak', privacy: { controllerName: 'Hidden' } }), { enabled: false });
});

test('email renderer builds a dynamic field table, escapes customer values, keeps subject text safe and supports configured placeholders', () => {
  const fields = [
    { id: 'custom_1', type: 'text', label: 'Mã đơn hàng', value: '<img src=x onerror=alert(1)>', displayValue: '<img src=x onerror=alert(1)>' },
    { id: 'custom_2', type: 'checkbox', label: 'Nhu cầu <mới>', value: ['a'], displayValue: 'Tư vấn & báo giá' }
  ];
  const emails = defaultEmailNotificationSettings();
  for (const token of LEAD_EMAIL_PLACEHOLDERS) assert.ok(emails.templateHtml.includes(`{{${token}}}`), `template has ${token}`);
  assert.ok(emails.subjectTemplate.includes('{{leadCode}}'));
  const rendered = renderLeadEmail({
    subjectTemplate: emails.subjectTemplate, templateHtml: emails.templateHtml, fields,
    leadCode: 'LD-TEST-0001', submittedAt: '31/12/2026 12:00', consentStatus: 'Đã đồng ý xử lý dữ liệu cá nhân',
    consentVersion: 'v7', consentAcceptedAt: '31/12/2026 12:00:01', controllerName: 'Công ty ABC',
    privacyEmail: 'privacy@abc.example', adminUrl: 'https://chat.example/admin/leads?lead=lead-id'
  });
  assert.ok(rendered.subject.includes('LD-TEST-0001'));
  assert.ok(rendered.html.includes('Mã đơn hàng')); assert.ok(rendered.html.includes('Nhu cầu &lt;mới&gt;'));
  assert.ok(rendered.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!rendered.html.includes('<img src=x'), 'customer data is HTML-escaped');
  assert.ok(rendered.html.includes('{{leadCode}}') === false); assert.ok(rendered.html.includes('{{fieldsTable}}') === false);
  assert.equal(escapeLeadHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  assert.ok(renderLeadEmail({ subjectTemplate: 'Khách mới {{unknown}}', templateHtml: '{{unknown}}', fields: [], leadCode: 'X', submittedAt: 'T', consentStatus: 'S', consentVersion: 'V', consentAcceptedAt: 'A', controllerName: 'C', privacyEmail: 'p@c.e', adminUrl: '/u' }).html.includes('{{unknown}}'));
});
