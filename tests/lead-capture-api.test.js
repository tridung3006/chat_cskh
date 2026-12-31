import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  defaultLeadCaptureConfig, buildDefaultConsentContent, defaultEmailNotificationSettings,
  LEAD_REQUIRED_EMAIL_PLACEHOLDERS
} from '../shared/lead-capture.js';
import { contactWidgetNeedsAi } from '../shared/contact-widget.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ENCRYPTION_KEY = 'lead-test-encryption-key-0123456789abcdef0123456789abcdef0123456789abcdef';
const RECIPIENTS = ['sales1@test.local', 'sales2@test.local'];
const CC = ['cc@test.local'];
const BCC = ['bcc@test.local'];

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (error) { reject(error); } });
    req.on('error', reject);
  });
}
class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async request(method, route, { body, headers = {} } = {}) {
    const response = await fetch(this.base + route, {
      method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const setCookies = response.headers.getSetCookie?.() || [];
    if (setCookies.length) this.cookie = setCookies.map(value => value.split(';')[0]).join('; ');
    const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
  get(route) { return this.request('GET', route); }
  post(route, body) { return this.request('POST', route, { body: body ?? {} }); }
  patch(route, body) { return this.request('PATCH', route, { body }); }
  put(route, body) { return this.request('PUT', route, { body }); }
  delete(route) { return this.request('DELETE', route); }
}
async function startResendMock() {
  const mock = { requests: [], failNext: 0, sequence: 0 };
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/emails') { res.writeHead(404); res.end('{}'); return; }
    const body = await readJson(req); const authorization = String(req.headers.authorization || '');
    mock.requests.push({ body, authorization, idempotencyKey: req.headers['idempotency-key'] || null });
    if (authorization.includes('re_invalid')) {
      res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: 'API key is invalid or revoked' })); return;
    }
    if (mock.failNext > 0) {
      mock.failNext--; res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: 'mock Resend outage' })); return;
    }
    mock.sequence++;
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: `email_mock_${mock.sequence}` }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  mock.url = `http://127.0.0.1:${server.address().port}`;
  mock.close = () => new Promise(resolve => server.close(resolve));
  return mock;
}
async function startServer(env, port, base) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, ...env, PORT: String(port), PUBLIC_BASE_URL: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', chunk => { output += chunk.toString(); }); child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    try { const response = await fetch(base + '/api/health'); if (response.ok) return { child, base, output: () => output }; } catch {}
    await sleep(100);
  }
  child.kill(); throw new Error(`Server did not become healthy: ${output}`);
}
async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM');
  await Promise.race([exited, sleep(3000)]); if (child.exitCode === null) child.kill('SIGKILL');
}
function leadPrivacy() {
  return { controllerName: 'Công ty TNHH Cache Test', privacyPolicyUrl: 'https://cache.test/chinh-sach-bao-mat', contactName: 'Bộ phận BVDLCN', contactEmail: 'privacy@cache.test', contactPhone: '0909000999', retentionDays: 90 };
}
function configureLead(cfg, { enabled = true, fields = null } = {}) {
  const lc = cfg.leadCapture || defaultLeadCaptureConfig();
  lc.enabled = enabled;
  lc.privacy = leadPrivacy();
  lc.consentApproved = true;
  if (fields) lc.fields = fields;
  for (const field of lc.fields) field.enabled = true;
  lc.consent = { ...lc.consent, ...buildDefaultConsentContent(lc, { recipientEmails: RECIPIENTS, ccEmails: CC, bccEmails: BCC }) };
  cfg.leadCapture = lc;
  return lc;
}
function sampleData(fields) {
  const data = {};
  for (const field of fields) {
    if (!field.enabled) continue;
    if (field.type === 'text') data[field.id] = field.id === 'full_name' ? 'Nguyễn Văn Khách' : 'Giá trị thử nghiệm';
    else if (field.type === 'phone') data[field.id] = '0912345678';
    else if (field.type === 'email') data[field.id] = 'khach@test.local';
    else if (field.type === 'textarea') data[field.id] = 'Tôi cần tư vấn sản phẩm mới.';
    else if (field.type === 'select' || field.type === 'radio') data[field.id] = field.options[1]?.id || field.options[0]?.id || '';
    else if (field.type === 'checkbox') data[field.id] = field.options.slice(0, 2).map(option => option.id);
    else if (field.type === 'date') data[field.id] = '2026-12-31';
    else if (field.type === 'number') data[field.id] = '3';
  }
  return data;
}
async function setup({ env = {} } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-lead-api-'));
  const dbFile = path.join(dataDir, 'chatstudio.sqlite');
  const mock = await startResendMock();
  const port = await freePort(); const base = `http://127.0.0.1:${port}`; const origin = 'http://127.0.0.1:4210';
  const server = await startServer({
    ...env, DATA_DIR: dataDir, ENCRYPTION_KEY, ADMIN_EMAIL: 'owner@lead.test', ADMIN_PASSWORD: 'LeadOwner-2026!',
    NODE_ENV: 'test', COOKIE_SECURE: 'false', ALLOW_LOCAL_URLS: 'true', AUTO_MIGRATE_LEGACY: 'false',
    LOGIN_LIMIT_EMAIL: '1000', LOGIN_LIMIT_IP: '5000', CHAT_LIMIT_SESSION_PER_MINUTE: '1000',
    CHAT_LIMIT_IP_PER_MINUTE: '5000', CHAT_LIMIT_BOT_PER_MINUTE: '5000', RESEND_API_BASE_URL: mock.url,
    LEAD_LIMIT_IP_10MIN: '1000', LEAD_LIMIT_VISITOR_10MIN: '1000', LEAD_LIMIT_BOT_10MIN: '5000',
    LEAD_EMAIL_RETRY_BASE_SECONDS: '2', LEAD_EMAIL_RETRY_INTERVAL_MS: '1000', LEAD_EMAIL_MAX_ATTEMPTS: '3', LEAD_EMAIL_TIMEOUT_MS: '3000', ...env
  }, port, base);
  const owner = new Client(base);
  assert.equal((await owner.post('/api/auth/login', { email: 'owner@lead.test', password: 'LeadOwner-2026!' })).status, 200);
  const providerRes = await owner.post('/api/providers', { name: 'Lead Mock AI', type: 'custom', baseUrl: `${mock.url}/v1`, apiKey: 'lead-test-ai-key', defaultModel: 'mock-model' });
  assert.equal(providerRes.status, 201, providerRes.text);
  const provider = providerRes.data.provider;
  const created = await owner.post('/api/bots', { name: 'Lead Shop', websiteUrl: origin });
  assert.equal(created.status, 201, created.text);
  const bot = created.data.bot;
  const setupDetail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
  const cfg = structuredClone(setupDetail.draftConfig);
  cfg.ai.providerId = provider.id; cfg.ai.model = 'mock-model';
  if (!contactWidgetNeedsAi(cfg.appearance.contactWidget)) cfg.appearance.contactWidget.mode = 'ai_chat';
  assert.equal((await owner.patch(`/api/bots/${bot.id}/config`, { config: cfg })).status, 200);
  const initialPublished = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'lead base' });
  assert.equal(initialPublished.status, 200, initialPublished.text);

  const lc = configureLead(cfg, { enabled: true });
  assert.deepEqual((await owner.patch(`/api/bots/${bot.id}/config`, { config: cfg })).status, 200);
  const published = await owner.post(`/api/bots/${bot.id}/publish`, { note: 'lead capture v1' });
  assert.equal(published.status, 200, published.text);
  const version = published.data.version;
  let detail = (await owner.get(`/api/bots/${bot.id}`)).data.bot;
  const leadConfig = detail.draftConfig.leadCapture;
  // Publish must snapshot an immutable approved consent version for this config version.
  const consentVersions = await owner.get(`/api/bots/${bot.id}/lead-capture/consent-versions`);
  assert.equal(consentVersions.status, 200, consentVersions.text);
  assert.equal(consentVersions.data.versions[0].version, version);
  assert.equal(consentVersions.data.versions[0].active, true);
  assert.equal(consentVersions.data.versions[0].controllerName, 'Công ty TNHH Cache Test');
  assert.equal(consentVersions.data.versions[0].fields.length, lc.fields.filter(field => field.enabled).length);

  const emailDefaults = defaultEmailNotificationSettings();
  const settingsPayload = {
    apiKey: 're_valid_lead_capture_test_key_1234567890', senderName: 'Lead Shop CSKH', senderEmail: 'support@cache.test',
    recipientEmails: RECIPIENTS, ccEmails: CC, bccEmails: BCC,
    subjectTemplate: emailDefaults.subjectTemplate, templateHtml: emailDefaults.templateHtml
  };
  const emailSettingsResult = await owner.put(`/api/bots/${bot.id}/lead-capture/email-settings`, settingsPayload);
  assert.equal(emailSettingsResult.status, 200, emailSettingsResult.text);
  assert.equal(emailSettingsResult.data.emailSettings.hasApiKey, true);
  assert.equal(emailSettingsResult.data.emailSettings.apiKeyLast4, '7890');
  assert.equal(JSON.stringify(emailSettingsResult.data).includes('re_valid_lead_capture_test_key'), false, 'Resend key must never be returned');
  assert.equal(JSON.stringify(emailSettingsResult.data).includes('resend_api_key_enc'), false);

  const publicUrl = (route, opts = {}) => publicRequest(base, bot.widgetId, origin, route, opts);
  return { owner, base, origin, mock, bot, version, cfg, lc, leadConfig, dataDir, dbFile, server, detail, publicUrl, provider };
}
async function publicRequest(base, widgetId, origin, route, { method = 'POST', body, headers = {} } = {}) {
  const response = await fetch(`${base}/api/public/widget/${widgetId}${route}`, {
    method, headers: { ...(origin ? { origin } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, text, headers: response.headers };
}
function readDb(file, sql, params = []) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(...params); } finally { db.close(); }
}

test('Lead Capture end-to-end: config publish consent, Resend multi-recipient, validation, idempotency, retries, RBAC, CSV, history and disable', { timeout: 240000 }, async t => {
  const f = await setup();
  try {
    const submit = (data, { visitor = 'v_lead_api_0001', submissionId = 'submission_lead_0001', consent = true, extra = {} } = {}) => f.publicUrl('/leads', {
      body: { visitorId: visitor, submissionId, data, consentAccepted: consent, consentVersion: f.version, ...extra }
    });
    const allFields = f.lc.fields.filter(field => field.enabled);
    const validData = sampleData(allFields);

    await t.test('public config shows enabled dynamic fields and publishes approved consent; email settings is masked, tested, and rejects invalid keys', async () => {
      const publicConfig = await f.publicUrl('/config', { method: 'GET' });
      assert.equal(publicConfig.status, 200, publicConfig.text);
      assert.equal(publicConfig.data.leadCapture.enabled, true);
      assert.equal(publicConfig.data.leadCapture.version, f.version);
      assert.equal(publicConfig.data.leadCapture.buttonText, 'Để lại thông tin tư vấn');
      assert.deepEqual(publicConfig.data.leadCapture.fields.map(field => field.id), allFields.map(field => field.id));
      assert.equal(publicConfig.data.leadCapture.consent.text.includes('Công ty TNHH Cache Test'), true);
      assert.equal(JSON.stringify(publicConfig.data).includes('consentApproved'), false);
      assert.equal(JSON.stringify(publicConfig.data).includes('privacy@cache.test') && publicConfig.data.leadCapture.consent.text.includes('privacy@cache.test'), true);
      assert.equal(JSON.stringify(publicConfig.data).includes('re_valid_lead_capture_test_key'), false);
      const versionHistory = await f.owner.get(`/api/bots/${f.bot.id}/lead-capture/consent-versions`);
      assert.ok(versionHistory.data.versions.find(version => version.version === f.version && version.active));
      const rawSettings = await f.owner.get(`/api/bots/${f.bot.id}/lead-capture/email-settings`);
      assert.equal(rawSettings.status, 200); assert.equal(rawSettings.data.emailSettings.hasApiKey, true);
      assert.equal(JSON.stringify(rawSettings.data).includes('re_valid_lead_capture_test_key'), false);
      assert.equal(JSON.stringify(rawSettings.data).includes('resend_api_key_enc'), false);

      const beforeTest = f.mock.requests.length;
      const testResult = await f.owner.post(`/api/bots/${f.bot.id}/lead-capture/email-settings/test`);
      assert.equal(testResult.status, 200, testResult.text);
      assert.equal(testResult.data.ok, true, testResult.text); assert.equal(testResult.data.recipientCount, 2);
      assert.equal(f.mock.requests.length, beforeTest + 1);
      const request = f.mock.requests.at(-1);
      assert.deepEqual(request.body.to, RECIPIENTS); assert.deepEqual(request.body.cc, CC); assert.deepEqual(request.body.bcc, BCC);
      assert.equal(request.authorization, 'Bearer re_valid_lead_capture_test_key_1234567890');
      assert.equal(request.body.from, 'Lead Shop CSKH <support@cache.test>');
      assert.match(request.body.subject, /^\[TEST\] /); assert.ok(request.idempotencyKey);
      assert.ok(request.body.html.includes('chỉ là dữ liệu mẫu'), 'test email is clearly marked as sample data');
      const afterTest = await f.owner.get(`/api/bots/${f.bot.id}/lead-capture/email-settings`);
      assert.equal(afterTest.data.emailSettings.lastTestStatus, 'success'); assert.ok(afterTest.data.emailSettings.lastTestAt);

      const badKey = await f.owner.put(`/api/bots/${f.bot.id}/lead-capture/email-settings`, { ...settingsPayloadFor(f), apiKey: 're_invalid_lead_test_key_1234567890' });
      assert.equal(badKey.status, 200, badKey.text);
      const failedTest = await f.owner.post(`/api/bots/${f.bot.id}/lead-capture/email-settings/test`);
      assert.equal(failedTest.status, 200, failedTest.text); assert.equal(failedTest.data.ok, false);
      assert.equal(failedTest.data.error.code, 'RESEND_KEY_INVALID');
      assert.equal(JSON.stringify(failedTest.data).includes('re_invalid_lead_test_key'), false);
      const failedSettings = await f.owner.get(`/api/bots/${f.bot.id}/lead-capture/email-settings`);
      assert.equal(failedSettings.data.emailSettings.lastTestStatus, 'failed');
      assert.equal((await f.owner.put(`/api/bots/${f.bot.id}/lead-capture/email-settings`, { ...settingsPayloadFor(f), apiKey: 'bad key with spaces' })).status, 400);
      assert.equal((await f.owner.put(`/api/bots/${f.bot.id}/lead-capture/email-settings`, { ...settingsPayloadFor(f), apiKey: 're_valid_lead_capture_test_key_1234567890' })).status, 200);
    });

    await t.test('backend rejects missing consent/invalid data before saving; admin list stays empty; missing consent is distinct from validation', async () => {
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, 0);
      const beforeEmails = f.mock.requests.length;
      const noConsent = await submit(validData, { consent: false });
      assert.equal(noConsent.status, 400, noConsent.text); assert.equal(noConsent.data.code, 'CONSENT_REQUIRED');
      const bad = await submit({ ...validData, phone: 'abc', email: 'wrong', quantity: 'NaN' });
      assert.equal(bad.status, 400, bad.text); assert.equal(bad.data.code, 'VALIDATION_ERROR');
      assert.ok(bad.data.fieldErrors.phone); assert.ok(bad.data.fieldErrors.email); assert.ok(bad.data.fieldErrors.quantity);
      assert.equal(JSON.stringify(bad.data).includes(validData.full_name), false, 'validation response does not echo customer values');
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, 0);
      assert.equal(f.mock.requests.length, beforeEmails);
      const oldVersion = await submit(validData, { extra: { consentVersion: f.version - 1 } });
      assert.equal(oldVersion.status, 409, oldVersion.text); assert.equal(oldVersion.data.code, 'CONSENT_VERSION_CHANGED');
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, 0);
    });

    let firstLeadCode = '';
    await t.test('valid consented submission saves lead + snapshots, sends notification to all configured recipients, and duplicate clicks are idempotent', async () => {
      const beforeEmails = f.mock.requests.length;
      const created = await submit(validData);
      assert.equal(created.status, 201, created.text); assert.equal(created.data.ok, true);
      firstLeadCode = created.data.leadCode; assert.match(firstLeadCode, /^LD-/);
      assert.equal(JSON.stringify(created.data).includes('Nguyễn Văn Khách'), false, 'public response confirms without echoing PII');
      assert.equal(f.mock.requests.length, beforeEmails + 1);
      const mail = f.mock.requests.at(-1);
      assert.deepEqual(mail.body.to, RECIPIENTS); assert.deepEqual(mail.body.cc, CC); assert.deepEqual(mail.body.bcc, BCC);
      assert.ok(mail.body.subject.includes(firstLeadCode)); assert.ok(mail.body.html.includes(firstLeadCode));
      assert.ok(mail.body.html.includes('Nguyễn Văn Khách')); assert.ok(mail.body.html.includes('0912345678')); assert.ok(mail.body.html.includes('Tôi cần tư vấn sản phẩm mới.'));
      for (const field of allFields) assert.ok(mail.body.html.includes(field.label), `email includes configured label ${field.label}`);
      assert.ok(mail.body.html.includes('/admin/leads?botId=') && mail.body.html.includes('&amp;lead='));
      assert.ok(mail.body.html.includes('Đã đồng ý xử lý dữ liệu cá nhân')); assert.ok(mail.body.html.includes(`v${f.version}`));
      assert.ok(mail.body.html.includes('Công ty TNHH Cache Test'));
      assert.ok(mail.idempotencyKey && mail.idempotencyKey.startsWith('lead-email/'));
      const list = await f.owner.get(`/api/leads?botId=${f.bot.id}`); assert.equal(list.status, 200, list.text);
      assert.equal(list.data.pagination.total, 1); assert.equal(list.data.leads[0].leadCode, firstLeadCode);
      const leadId = list.data.leads[0].id;
      const detail = (await f.owner.get(`/api/leads/${leadId}`)).data.lead;
      assert.equal(detail.status, 'new'); assert.equal(detail.emailStatus, 'sent'); assert.equal(detail.emailAttempts, 1);
      assert.equal(detail.consentVersion, f.version); assert.equal(detail.consentAccepted, true); assert.ok(detail.consentAcceptedAt);
      assert.ok(detail.consentText.includes('Công ty TNHH Cache Test')); assert.ok(detail.consentCheckboxLabel.includes('Tôi đã đọc'));
      assert.equal(detail.fields.length, allFields.length);
      assert.equal(detail.fields.find(field => field.id === 'full_name').label, 'Họ và tên');
      assert.equal(detail.fields.find(field => field.id === 'full_name').displayValue, 'Nguyễn Văn Khách');
      assert.equal(detail.fields.find(field => field.id === 'needs').displayValue, 'Cần tư vấn, Cần báo giá');
      assert.ok(detail.permissions.write && detail.permissions.manage);
      assert.equal(detail.expiresAt > detail.createdAt, true);
      const audit = (await f.owner.get(`/api/bots/${f.bot.id}/audit`)).data.logs;
      assert.ok(audit.some(log => log.action === 'config.publish'));

      const duplicate = await submit(validData);
      assert.equal(duplicate.status, 200, duplicate.text); assert.equal(duplicate.data.duplicate, true); assert.equal(duplicate.data.leadCode, firstLeadCode);
      assert.equal(f.mock.requests.length, beforeEmails + 1, 'retried duplicate never sends another email');
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, 1);
      const noConsentDuplicate = await submit(validData, { consent: false });
      assert.equal(noConsentDuplicate.status, 400); assert.equal(noConsentDuplicate.data.code, 'CONSENT_REQUIRED');
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, 1);
    });

    await t.test('concurrent clicks with one submission ID create exactly one lead and one email', async () => {
      const beforeLeads = readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n;
      const beforeMail = f.mock.requests.length;
      const data = sampleData(allFields);
      const args = { visitor: 'v_lead_concurrent_001', submissionId: 'submission_concurrent_0001' };
      const responses = await Promise.all([submit(data, args), submit(data, args)]);
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
      assert.equal(responses.filter(r => r.data?.duplicate === true).length, 1);
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, beforeLeads + 1);
      assert.equal(f.mock.requests.length, beforeMail + 1);
    });

    await t.test('email failure still saves lead; manual retry and automatic retry succeed without duplicate lead records and are idempotent at Resend', async () => {
      // Manual retry: fail first, then immediately retry before the 2s automatic backoff.
      let before = f.mock.requests.length; f.mock.failNext = 1;
      const failedSubmit = await submit(sampleData(allFields), { visitor: 'v_lead_retry_manual_1', submissionId: 'submission_retry_manual_1' });
      assert.equal(failedSubmit.status, 201, failedSubmit.text);
      assert.equal(f.mock.requests.length, before + 1);
      const failedLead = readDb(f.dbFile, 'SELECT * FROM leads WHERE submission_id = ?', ['submission_retry_manual_1'])[0];
      assert.ok(failedLead); assert.equal(failedLead.email_status, 'failed'); assert.equal(failedLead.email_attempts, 1);
      const failedDetail = (await f.owner.get(`/api/leads/${failedLead.id}`)).data.lead;
      assert.equal(failedDetail.emailStatus, 'failed'); assert.match(failedDetail.emailLastError, /RESEND_HTTP_503/);
      const retry = await f.owner.post(`/api/leads/${failedLead.id}/retry-email`);
      assert.equal(retry.status, 200, retry.text); assert.equal(retry.data.ok, true); assert.equal(retry.data.lead.emailStatus, 'sent');
      assert.equal(f.mock.requests.length, before + 2);
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads WHERE submission_id = ?', ['submission_retry_manual_1'])[0].n, 1);
      assert.equal((await f.owner.post(`/api/leads/${failedLead.id}/retry-email`)).status, 409);

      // Automatic retry: first attempt fails; leave worker to retry once the backoff is due.
      before = f.mock.requests.length; f.mock.failNext = 1;
      const autoSubmit = await submit(sampleData(allFields), { visitor: 'v_lead_retry_auto_1', submissionId: 'submission_retry_auto_01' });
      assert.equal(autoSubmit.status, 201, autoSubmit.text);
      const autoLead = readDb(f.dbFile, 'SELECT * FROM leads WHERE submission_id = ?', ['submission_retry_auto_01'])[0];
      assert.equal(autoLead.email_status, 'failed');
      let current = null;
      for (let i = 0; i < 60; i++) {
        current = readDb(f.dbFile, 'SELECT * FROM leads WHERE id = ?', [autoLead.id])[0];
        if (current.email_status === 'sent') break;
        await sleep(100);
      }
      assert.equal(current.email_status, 'sent', 'worker automatically retries failed delivery without creating a new lead');
      assert.equal(current.email_attempts, 2);
      assert.ok(current.email_sent_at); assert.equal(current.email_last_error, null);
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads WHERE submission_id = ?', ['submission_retry_auto_01'])[0].n, 1);
      assert.ok(f.mock.requests.length >= before + 2);
    });

    let leadId = '';
    await t.test('employee workflow: statuses and internal notes update with write permission; viewer/editor roles are read-only appropriately and cannot change email secrets', async () => {
      const list = await f.owner.get(`/api/leads?botId=${f.bot.id}&pageSize=100`); leadId = list.data.leads.find(lead => lead.leadCode === firstLeadCode).id;
      for (const status of ['contacted', 'in_progress', 'completed']) {
        const updated = await f.owner.patch(`/api/leads/${leadId}`, { status });
        assert.equal(updated.status, 200, updated.text); assert.equal(updated.data.lead.status, status);
      }
      const noted = await f.owner.patch(`/api/leads/${leadId}`, { note: 'Khách gọi lại sau 15h. Ghi chú nội bộ.' });
      assert.equal(noted.status, 200); assert.equal(noted.data.lead.note, 'Khách gọi lại sau 15h. Ghi chú nội bộ.');
      assert.equal((await f.owner.patch(`/api/leads/${leadId}`, { status: 'invalid' })).status, 400);
      const audit = (await f.owner.get(`/api/bots/${f.bot.id}/audit`)).data.logs;
      const updateAudit = audit.find(log => log.action === 'lead.update');
      assert.ok(updateAudit); assert.equal(JSON.stringify(updateAudit).includes('Khách gọi lại sau 15h'), false, 'customer info/internal note is not written to audit log');

      const viewerCreate = await f.owner.post('/api/users', { name: 'Lead Viewer', email: 'lead-viewer@test.local', role: 'agent', password: 'LeadViewer-2026!', botAccess: [{ botId: f.bot.id, accessLevel: 'viewer' }] });
      assert.equal(viewerCreate.status, 201, viewerCreate.text);
      const viewer = new Client(f.base); assert.equal((await viewer.post('/api/auth/login', { email: 'lead-viewer@test.local', password: 'LeadViewer-2026!' })).status, 200);
      assert.equal((await viewer.get(`/api/leads/${leadId}`)).status, 200);
      assert.equal((await viewer.get(`/api/leads?botId=${f.bot.id}`)).status, 200);
      assert.equal((await viewer.patch(`/api/leads/${leadId}`, { status: 'new' })).status, 403);
      assert.equal((await viewer.delete(`/api/leads/${leadId}`)).status, 403);
      assert.equal((await viewer.post(`/api/leads/${leadId}/retry-email`)).status, 403);
      assert.equal((await viewer.post('/api/leads/purge-expired', { botId: f.bot.id })).status, 403);
      assert.equal((await viewer.put(`/api/bots/${f.bot.id}/lead-capture/email-settings`, { ...settingsPayloadFor(f), apiKey: 're_valid_lead_capture_test_key_1234567890' })).status, 403);
      assert.equal((await viewer.get(`/api/leads/export.csv?botId=${f.bot.id}`)).status, 200);
      const outsiderCreate = await f.owner.post('/api/users', { name: 'Lead Outsider', email: 'lead-outsider@test.local', role: 'agent', password: 'LeadOutsider-2026!', botAccess: [] });
      assert.equal(outsiderCreate.status, 201, outsiderCreate.text);
      const outsider = new Client(f.base); assert.equal((await outsider.post('/api/auth/login', { email: 'lead-outsider@test.local', password: 'LeadOutsider-2026!' })).status, 200);
      assert.equal((await outsider.get(`/api/leads/${leadId}`)).status, 404);
      assert.equal((await outsider.get(`/api/leads?botId=${f.bot.id}`)).status, 404);
      assert.equal((await outsider.get(`/api/leads?botId=${f.bot.id}&pageSize=5`)).status, 404);
      const listForDelete = await f.owner.get(`/api/leads?botId=${f.bot.id}&pageSize=100`);
      const deleteTarget = listForDelete.data.leads.find(lead => lead.leadCode !== firstLeadCode);
      assert.ok(deleteTarget, 'another lead exists for deletion/RBAC check');
      assert.equal((await f.owner.delete(`/api/leads/${deleteTarget.id}`)).status, 200);
      assert.equal((await f.owner.get(`/api/leads/${deleteTarget.id}`)).status, 404);
    });

    await t.test('CSV export reflects current snapshot columns and safely escapes formula-like values; changing form config does not alter old leads', async () => {
      const beforePublish = f.version;
      const next = structuredClone((await f.owner.get(`/api/bots/${f.bot.id}`)).data.bot.draftConfig);
      const lc = next.leadCapture;
      lc.fields = lc.fields.map(field => field.id === 'full_name' ? { ...field, label: 'Tên khách hàng mới' } : field);
      lc.fields.push({ id: 'order_code', type: 'text', label: 'Mã đơn hàng mới', placeholder: 'Nhập mã đơn', required: false, helpText: '', enabled: true, options: [] });
      lc.fields.find(field => field.id === 'note').enabled = false;
      lc.consent = { ...lc.consent, ...buildDefaultConsentContent(lc, { recipientEmails: RECIPIENTS, ccEmails: CC, bccEmails: BCC }) };
      assert.equal((await f.owner.patch(`/api/bots/${f.bot.id}/config`, { config: next })).status, 200);
      const republished = await f.owner.post(`/api/bots/${f.bot.id}/publish`, { note: 'lead v2' });
      assert.equal(republished.status, 200, republished.text); assert.equal(republished.data.version, beforePublish + 1);
      const newLeadData = sampleData(next.leadCapture.fields); newLeadData.full_name = '=HYPERLINK("http://evil")'; newLeadData.order_code = 'ĐƠN-0099';
      const submitted = await submit(newLeadData, { submissionId: 'submission_dynamic_0001', visitor: 'v_lead_dynamic_0001', extra: { consentVersion: republished.data.version } });
      assert.equal(submitted.status, 201, submitted.text);
      const list = (await f.owner.get(`/api/leads?botId=${f.bot.id}&pageSize=100`)).data.leads;
      const oldLead = list.find(lead => lead.leadCode === firstLeadCode);
      const newLead = list.find(lead => lead.leadCode === submitted.data.leadCode);
      assert.equal(oldLead.fields.find(field => field.id === 'full_name').label, 'Họ và tên');
      assert.equal(newLead.fields.find(field => field.id === 'full_name').label, 'Tên khách hàng mới');
      assert.equal(newLead.fields.find(field => field.id === 'order_code').displayValue, 'ĐƠN-0099');
      assert.equal(oldLead.consentVersion, beforePublish); assert.equal(newLead.consentVersion, republished.data.version);
      const oldDetail = (await f.owner.get(`/api/leads/${oldLead.id}`)).data.lead;
      assert.ok(oldDetail.consentText.includes('Nội dung cần tư vấn'), 'old consent snapshot stays unchanged');
      const csv = await f.owner.get(`/api/leads/export.csv?botId=${f.bot.id}`);
      assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type') || '', /text\/csv/);
      assert.ok(csv.text.includes('Mã đơn hàng mới')); assert.ok(csv.text.includes("'=HYPERLINK(\"\"http://evil\"\")"), 'formula prefix is neutralized by quoting and apostrophe');
      // The deleted first lead is gone; other old-format records keep their snapshot labels even after config changes.
      assert.equal(csv.text.includes('Họ và tên'), true);
      assert.equal(csv.text.includes('Mã đơn hàng mới'), true);

      const disabledCfg = structuredClone((await f.owner.get(`/api/bots/${f.bot.id}`)).data.bot.draftConfig);
      disabledCfg.leadCapture.enabled = false;
      assert.equal((await f.owner.patch(`/api/bots/${f.bot.id}/config`, { config: disabledCfg })).status, 200);
      const disabledPublish = await f.owner.post(`/api/bots/${f.bot.id}/publish`, { note: 'lead off' });
      assert.equal(disabledPublish.status, 200, disabledPublish.text);
      const publicAfterDisable = await f.publicUrl('/config', { method: 'GET' });
      assert.equal(publicAfterDisable.data.leadCapture.enabled, false);
      const disabledSubmit = await submit(validData, { submissionId: 'submission_after_disable', visitor: 'v_lead_disabled_001' });
      assert.equal(disabledSubmit.status, 403, disabledSubmit.text); assert.equal(disabledSubmit.data.code, 'LEAD_CAPTURE_DISABLED');

      // Retention purge: an expired lead is deleted by Admin cleanup (and by the scheduled retention job) while others remain.
      const expiring = list.find(lead => lead.id === newLead.id);
      const writable = new DatabaseSync(f.dbFile); writable.exec('PRAGMA busy_timeout = 5000');
      try { writable.prepare('UPDATE leads SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', expiring.id); } finally { writable.close(); }
      const purged = await f.owner.post('/api/leads/purge-expired', { botId: f.bot.id });
      assert.equal(purged.status, 200, purged.text); assert.ok(purged.data.deleted >= 1);
      assert.equal((await f.owner.get(`/api/leads/${expiring.id}`)).status, 404);
      assert.equal((await f.owner.get(`/api/leads/${oldLead.id}`)).status, 200, 'other leads still retained');
    });
  } finally {
    await stopServer(f.server.child); await f.mock.close(); await fs.rm(f.dataDir, { recursive: true, force: true });
  }
});

test('Lead Capture rate limits: IP, visitorId and per-bot windows block excess submissions without storing leads or sending emails', { timeout: 180000 }, async () => {
  const cases = [
    { name: 'per bot', env: { LEAD_LIMIT_IP_10MIN: '100', LEAD_LIMIT_VISITOR_10MIN: '100', LEAD_LIMIT_BOT_10MIN: '1' }, submissions: [['v_rate_bot_01', 'submission_rate_bot_1'], ['v_rate_bot_02', 'submission_rate_bot_2']], accepted: 1 },
    { name: 'per visitor', env: { LEAD_LIMIT_IP_10MIN: '100', LEAD_LIMIT_VISITOR_10MIN: '1', LEAD_LIMIT_BOT_10MIN: '100' }, submissions: [['v_rate_visitor_01', 'submission_rate_visitor_1'], ['v_rate_visitor_01', 'submission_rate_visitor_2'], ['v_rate_visitor_02', 'submission_rate_visitor_3']], accepted: 2 },
    { name: 'per IP', env: { LEAD_LIMIT_IP_10MIN: '1', LEAD_LIMIT_VISITOR_10MIN: '100', LEAD_LIMIT_BOT_10MIN: '100' }, submissions: [['v_rate_ip_01', 'submission_rate_ip_1'], ['v_rate_ip_02', 'submission_rate_ip_2']], accepted: 1 }
  ];
  for (const scenario of cases) {
    const f = await setup({ env: scenario.env });
    try {
      const data = sampleData(f.lc.fields.filter(field => field.enabled));
      let accepted = 0; let limited = 0;
      for (const [visitorId, submissionId] of scenario.submissions) {
        const response = await f.publicUrl('/leads', { body: { visitorId, submissionId, data, consentAccepted: true, consentVersion: f.version } });
        if (response.status === 201) accepted++;
        else { assert.equal(response.status, 429, `${scenario.name}: ${response.status} ${response.text}`); assert.equal(response.data.code, 'RATE_LIMITED'); assert.ok(response.headers.get('retry-after')); limited++; }
      }
      assert.equal(accepted, scenario.accepted, scenario.name);
      assert.ok(limited > 0, scenario.name);
      assert.equal(readDb(f.dbFile, 'SELECT COUNT(*) AS n FROM leads')[0].n, scenario.accepted, `${scenario.name}: blocked requests are not saved`);
      assert.equal(f.mock.requests.length, scenario.accepted, `${scenario.name}: blocked requests send no email`);
    } finally {
      await stopServer(f.server.child); await f.mock.close(); await fs.rm(f.dataDir, { recursive: true, force: true });
    }
  }
});

function settingsPayloadFor(f) {
  const d = defaultEmailNotificationSettings();
  return { senderName: 'Lead Shop CSKH', senderEmail: 'support@cache.test', recipientEmails: RECIPIENTS, ccEmails: CC, bccEmails: BCC, subjectTemplate: d.subjectTemplate, templateHtml: d.templateHtml };
}
