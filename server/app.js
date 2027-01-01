import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { db } from './db.js';
import { requireAuth } from './auth.js';
import { ApiError, sanitizeErrorMessage } from './security.js';
import authRoutes from './routes/auth.js';
import providersRoutes from './routes/providers.js';
import { settingsRouter, usersRouter } from './routes/settings.js';
import botsRoutes from './routes/bots.js';
import knowledgeRoutes from './routes/knowledge.js';
import playgroundRoutes from './routes/playground.js';
import conversationsRoutes from './routes/conversations.js';
import analyticsRoutes from './routes/analytics.js';
import publicRoutes from './routes/public.js';
import { leadCaptureRouter, leadsRouter } from './routes/leads.js';

export const app = express();
if (config.trustProxy) app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  const incoming = String(req.headers['x-request-id'] || '');
  req.requestId = /^[a-zA-Z0-9._-]{8,80}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: config.isProduction ? [] : null
    }
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '2mb', type: ['application/json', 'application/*+json'] }));

app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({
      ok: true, service: 'chat-studio', version: '2.0.0', time: new Date().toISOString(),
      database: 'ok', widgetBuilt: fs.existsSync(path.join(config.publicDir, 'widget.js')),
      adminBuilt: fs.existsSync(path.join(config.publicDir, 'admin', 'index.html'))
    });
  } catch {
    res.status(503).json({ ok: false, service: 'chat-studio', database: 'error' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/providers', providersRoutes);
app.use('/api/settings', settingsRouter);
app.use('/api/users', usersRouter);
app.use('/api/bots/:botId/knowledge', requireAuth, knowledgeRoutes);
app.use('/api/bots/:botId/playground', requireAuth, playgroundRoutes);
app.use('/api/bots/:botId/lead-capture', requireAuth, leadCaptureRouter);
app.use('/api/leads', leadsRouter);
app.use('/api/bots', botsRoutes);
app.use('/api/conversations', conversationsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/public', publicRoutes);
app.use('/api', (req, _res, next) => next(new ApiError(404, 'API_NOT_FOUND', 'API endpoint không tồn tại.')));

const publicDir = config.publicDir;
app.use(express.static(publicDir, {
  index: false,
  redirect: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('widget.js')) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (filePath.includes(`${path.sep}fonts${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (filePath.includes(`${path.sep}admin${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

app.get(['/admin', '/admin/', '/admin/*'], (req, res, next) => {
  // Express mặc định không phân biệt dấu gạch chéo cuối; chỉ chuyển hướng đúng đường dẫn thiếu slash.
  if (req.path === '/admin') return res.redirect(308, '/admin/');
  const index = path.join(publicDir, 'admin', 'index.html');
  if (!fs.existsSync(index)) return next(new ApiError(503, 'ADMIN_NOT_BUILT', 'Admin Portal chưa được build. Chạy npm run build.'));
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(index);
});
app.get('/', (_req, res) => res.redirect(302, '/admin/'));

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next(new ApiError(404, 'API_NOT_FOUND', 'API endpoint không tồn tại.'));
  res.status(404).type('text/plain').send('Không tìm thấy trang.');
});

app.use((error, req, res, _next) => {
  let status = Number(error?.status) || 500;
  let code = error?.code || 'INTERNAL_ERROR';
  let message = error?.message || 'Đã xảy ra lỗi máy chủ.';
  if (error?.type === 'entity.too.large') {
    status = 413;
    if (req.path.endsWith('/knowledge/upload')) {
      code = 'FILE_TOO_LARGE';
      message = `Tệp vượt quá dung lượng cho phép (tối đa ${Math.floor(config.uploadMaxBytes / 1024 / 1024)} MB mỗi tệp).`;
    } else { code = 'PAYLOAD_TOO_LARGE'; message = 'Dữ liệu hoặc tệp tải lên vượt quá giới hạn cho phép.'; }
  }
  else if (error instanceof SyntaxError && error.status === 400 && 'body' in error) { status = 400; code = 'INVALID_JSON'; message = 'JSON không hợp lệ.'; }
  else if (status >= 500) { code = 'INTERNAL_ERROR'; message = 'Đã xảy ra lỗi máy chủ. Vui lòng thử lại.'; }
  if (error?.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
  const requestId = req.requestId || crypto.randomUUID();
  if (status >= 500 || process.env.LOG_REQUESTS === 'true') {
    console.error(JSON.stringify({
      event: 'request_error', requestId, method: req.method, path: req.path, status, code,
      message: sanitizeErrorMessage(error?.message || 'Unknown error', 400), at: new Date().toISOString()
    }));
  }
  if (res.headersSent) return;
  res.status(status).json({ error: message, code, requestId });
});
