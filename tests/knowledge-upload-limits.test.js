import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ENCRYPTION_KEY = 'knowledge-upload-test-encryption-key-0123456789abcdef0123456789abcdef';
const DEPLOYED_ENV_MAX = 10 * 1024 * 1024;
const RAISED_DEFAULT = 25 * 1024 * 1024;

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async request(method, route, { body, headers = {}, raw = false } = {}) {
    const response = await fetch(this.base + route, {
      method,
      headers: { ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
    });
    const setCookies = response.headers.getSetCookie?.() || [];
    if (setCookies.length) this.cookie = setCookies.map(value => value.split(';')[0]).join('; ');
    const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
  get(route) { return this.request('GET', route); }
  post(route, body) { return this.request('POST', route, { body: body ?? {} }); }
}

async function startServer(dataDir, port, env) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env, NODE_ENV: 'test', DATA_DIR: dataDir, PORT: String(port), PUBLIC_BASE_URL: base,
      ENCRYPTION_KEY, ADMIN_EMAIL: 'owner@upload.test', ADMIN_PASSWORD: 'UploadOwner-2026!',
      COOKIE_SECURE: 'false', AUTO_MIGRATE_LEGACY: 'false', UPLOAD_MAX_BYTES: String(DEPLOYED_ENV_MAX), ...env
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    try { const response = await fetch(base + '/api/health'); if (response.ok) return { child, base, output: () => output }; } catch {}
    await sleep(100);
  }
  child.kill();
  throw new Error(`Server did not become healthy: ${output}`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await Promise.race([exited, sleep(3000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function upload(owner, botId, name, buffer, type = 'text/plain') {
  return owner.request('POST', `/api/bots/${botId}/knowledge/upload?isOfficial=0`, {
    raw: true, body: buffer,
    headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), 'x-file-type': type }
  });
}

async function setupSession(dataDir, port, env) {
  const server = await startServer(dataDir, port, env);
  const owner = new Client(server.base);
  const login = await owner.post('/api/auth/login', { email: 'owner@upload.test', password: 'UploadOwner-2026!' });
  assert.equal(login.status, 200, login.text);
  const created = await owner.post('/api/bots', { name: 'Knowledge Upload QA', websiteUrl: 'https://upload-qa.example' });
  assert.equal(created.status, 201, created.text);
  return { server, owner, bot: created.data.bot };
}

test('Knowledge upload limit: deployed 10 MB env no longer blocks a 13 MB file; default is 25 MB and old env is migrated', { timeout: 180000 }, async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-upload-limit-'));
  const port = await freePort();
  const session = await setupSession(dataDir, port, {});
  try {
    const state = await session.owner.get(`/api/bots/${session.bot.id}/knowledge`);
    assert.equal(state.status, 200, state.text);
    assert.equal(state.data.limits?.uploadMaxBytes, RAISED_DEFAULT, 'default limit is raised to 25 MB despite legacy UPLOAD_MAX_BYTES=10MB in deployed env');
    assert.ok(state.data.limits?.uploadMaxFiles >= 3, 'UI is told it can select at least the three supplied files in one batch');
    const large = Buffer.alloc(13 * 1024 * 1024, 'A'); // > 10 MB, > the supplied 13,369,352-byte PDF, < 25 MB
    const result = await upload(session.owner, session.bot.id, 'large-13mb.txt', large);
    assert.equal(result.status, 202, result.text.slice(0, 600));
    assert.equal(result.data.source.type, 'file');
    assert.equal(result.data.source.config.size, large.length);
    assert.equal(result.data.source.config.fileName, 'large-13mb.txt');
    assert.ok(result.data.source.id);
    const after = await session.owner.get(`/api/bots/${session.bot.id}/knowledge`);
    assert.ok(after.data.sources.some(source => source.id === result.data.source.id && source.type === 'file'));
    assert.ok(after.data.sources.length >= 1);
  } finally {
    await stopServer(session.server.child);
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Knowledge upload limit: new KNOWLEDGE_UPLOAD_MAX_BYTES overrides legacy env and oversize is rejected clearly without creating a source', { timeout: 120000 }, async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-studio-upload-small-'));
  const port = await freePort();
  const session = await setupSession(dataDir, port, { KNOWLEDGE_UPLOAD_MAX_BYTES: '1024', KNOWLEDGE_UPLOAD_MAX_FILES: '3' });
  try {
    const state = await session.owner.get(`/api/bots/${session.bot.id}/knowledge`);
    assert.equal(state.status, 200, state.text);
    assert.equal(state.data.limits.uploadMaxBytes, 1024);
    assert.equal(state.data.limits.uploadMaxFiles, 3);
    const tooBig = await upload(session.owner, session.bot.id, 'too-big.txt', Buffer.alloc(2048, 'B'));
    assert.equal(tooBig.status, 413, tooBig.text.slice(0, 600));
    assert.equal(tooBig.data?.code, 'FILE_TOO_LARGE');
    assert.match(tooBig.data?.error || '', /tối đa/i);
    const small = await upload(session.owner, session.bot.id, 'small.txt', Buffer.from('Nội dung nhỏ hợp lệ cho kiểm thử.'));
    assert.equal(small.status, 202, small.text.slice(0, 600));
    const after = await session.owner.get(`/api/bots/${session.bot.id}/knowledge`);
    assert.equal(after.data.sources.length, 1, 'the rejected oversized upload did not create a source');
    assert.equal(after.data.sources[0].config.fileName, 'small.txt');
  } finally {
    await stopServer(session.server.child);
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
