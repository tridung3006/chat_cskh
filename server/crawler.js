import * as cheerio from 'cheerio';
import robotsParser from 'robots-parser';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { config } from './config.js';
import { isLocalHostname, isPrivateIp, ApiError } from './security.js';

const USER_AGENT = 'ChatStudioBot/2.0 (+site content indexer)';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isAllowedLocal(hostname) {
  return config.allowLocalUrls && !config.isProduction && isLocalHostname(hostname);
}

export async function resolveFetchTarget(input, { sameOrigin = '', requireHttps = true } = {}) {
  let url;
  try { url = new URL(input); } catch { throw new Error('URL không hợp lệ'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Chỉ hỗ trợ HTTP/HTTPS');
  if (url.username || url.password) throw new Error('URL không được chứa thông tin đăng nhập');
  if (url.protocol === 'http:' && !isAllowedLocal(url.hostname)) throw new Error('Chỉ cho phép HTTPS cho URL công khai');
  if (requireHttps && url.protocol !== 'https:' && !isAllowedLocal(url.hostname)) throw new Error('URL phải dùng HTTPS');
  if (url.port && !isAllowedLocal(url.hostname)) throw new Error('Không cho phép cổng tùy chỉnh');
  if (sameOrigin && url.origin !== sameOrigin) throw new Error('URL khác origin không được phép');
  const records = await dns.lookup(url.hostname, { all: true, verbatim: true });
  if (!records.length) throw new Error('Không phân giải được tên miền');
  if (records.some(record => isPrivateIp(record.address)) && !isAllowedLocal(url.hostname)) {
    throw new Error('URL trỏ tới địa chỉ mạng nội bộ');
  }
  const record = records.find(r => r.family === 4) || records[0];
  return { url, record };
}

export async function fetchPublic(input, {
  accept = 'text/html,text/plain;q=0.9',
  maxBytes = 2_000_000,
  timeoutMs = 12_000,
  sameOrigin = '',
  maxRedirects = 3
} = {}) {
  let target = new URL(input).href;
  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    const { url, record } = await resolveFetchTarget(target, { sameOrigin });
    const response = await new Promise((resolve, reject) => {
      const transport = url.protocol === 'https:' ? https : http;
      const request = transport.get(url, {
        headers: { 'user-agent': USER_AGENT, accept, 'accept-encoding': 'identity', connection: 'close' },
        servername: net.isIP(url.hostname) ? undefined : url.hostname,
        lookup: (_hostname, options, callback) => {
          if (options?.all) callback(null, [record]);
          else callback(null, record.address, record.family);
        }
      }, res => {
        const chunks = [];
        let total = 0;
        res.on('data', chunk => {
          total += chunk.length;
          if (total > maxBytes) {
            request.destroy(new Error('Nội dung trang vượt quá giới hạn cho phép'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          text: Buffer.concat(chunks).toString('utf8'),
          url: url.href
        }));
        res.on('error', reject);
      });
      request.setTimeout(timeoutMs, () => request.destroy(new Error('Hết thời gian tải trang')));
      request.on('error', reject);
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirect === maxRedirects || !response.headers.location) throw new Error('Quá nhiều chuyển hướng hoặc thiếu Location');
      target = new URL(response.headers.location, url).href;
      continue;
    }
    return response;
  }
  throw new Error('Quá nhiều chuyển hướng');
}

function shouldSkipUrl(url) {
  return /\.(jpe?g|png|gif|svg|webp|ico|pdf|zip|rar|7z|mp4|mp3|avi|mov|css|js|json|xml|woff2?|ttf|exe|apk|docx?|xlsx?)$/i.test(url.pathname);
}

export function extractHtml(html, url) {
  const $ = cheerio.load(html);
  $('script,style,noscript,svg,nav,footer,form,iframe,template,button,[aria-hidden="true"]').remove();
  const title = $('title').first().text().trim() || $('h1').first().text().trim() || new URL(url).pathname;
  const main = $('main,article,[role="main"]').first();
  const text = (main.length ? main.text() : $('body').text()).replace(/\s+/g, ' ').trim();
  const links = [];
  $('a[href]').each((_, element) => {
    const href = $(element).attr('href');
    if (!href) return;
    try {
      const next = new URL(href, url);
      next.hash = '';
      if (['http:', 'https:'].includes(next.protocol)) links.push(next.href);
    } catch {}
  });
  return { title: title.slice(0, 300), text, links };
}

export async function fetchPageAsDocument(input, { sameOrigin = '' } = {}) {
  const response = await fetchPublic(input, { accept: 'text/html,text/plain;q=0.9', sameOrigin });
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
  const type = String(response.headers['content-type'] || '').toLowerCase();
  const url = new URL(response.url);
  url.hash = '';
  if (type.includes('text/html') || type.includes('application/xhtml+xml')) {
    const page = extractHtml(response.text, url.href);
    return { title: page.title, text: page.text, url: url.href, links: page.links };
  }
  if (type.includes('text/plain') || type.includes('text/markdown')) {
    return { title: url.pathname.split('/').filter(Boolean).pop() || url.hostname, text: response.text.replace(/\s+/g, ' ').trim(), url: url.href, links: [] };
  }
  throw new Error('Định dạng nội dung không được hỗ trợ');
}

export async function crawlFromUrl({
  startUrl,
  maxPages = 30,
  maxDepth = 2,
  respectRobots = true,
  sameOriginOnly = true,
  onProgress = null
}) {
  const start = new URL(startUrl);
  const origin = start.origin;
  const cap = Math.max(1, Math.min(config.indexMaxPages, Number(maxPages) || 30));
  const depthCap = Math.max(0, Math.min(8, Number(maxDepth) || 2));
  let robots = robotsParser(new URL('/robots.txt', origin).href, '');
  if (respectRobots) {
    try {
      const response = await fetchPublic(new URL('/robots.txt', origin).href, { accept: 'text/plain', maxBytes: 256_000, sameOrigin: origin });
      if (response.status >= 200 && response.status < 300) robots = robotsParser(new URL('/robots.txt', origin).href, response.text);
    } catch {
      // robots.txt không bắt buộc; nếu không tải được, vẫn tôn trọng giới hạn same-origin.
    }
  }
  const allowed = input => {
    try {
      const url = new URL(input, start);
      url.hash = '';
      if (!['http:', 'https:'].includes(url.protocol)) return null;
      if (sameOriginOnly && url.origin !== origin) return null;
      if (shouldSkipUrl(url)) return null;
      return url;
    } catch { return null; }
  };
  const queue = [{ url: start.href, depth: 0 }];
  const seen = new Set();
  const docs = [];
  const failures = [];
  while (queue.length && seen.size < cap) {
    const item = queue.shift();
    const url = allowed(item.url);
    if (!url || seen.has(url.href)) continue;
    if (respectRobots && !robots.isAllowed(url.href, 'ChatStudioBot')) continue;
    seen.add(url.href);
    try {
      const page = await fetchPageAsDocument(url.href, { sameOrigin: sameOriginOnly ? origin : '' });
      if (page.text.length >= 40) docs.push({ title: page.title, text: page.text, url: page.url });
      if (onProgress) onProgress(docs.length, seen.size);
      if (item.depth < depthCap) {
        for (const link of page.links) {
          const next = allowed(link);
          if (next && !seen.has(next.href)) queue.push({ url: next.href, depth: item.depth + 1 });
        }
      }
      if (docs.length < cap) await sleep(40);
    } catch (error) {
      failures.push(`${url.href}: ${error.message}`);
    }
  }
  if (!docs.length) throw new Error(failures[0] || 'Không trích xuất được nội dung nào từ website');
  return {
    docs,
    pagesVisited: seen.size,
    warning: failures.length ? `${failures.length} URL không đọc được. ${failures.slice(0, 3).join(' | ')}` : null
  };
}

export async function fetchSpecificUrls(urls) {
  const docs = [];
  const failures = [];
  for (const input of urls) {
    try {
      const page = await fetchPageAsDocument(input);
      if (page.text.length < 40) throw new Error('Nội dung quá ngắn');
      docs.push({ title: page.title, text: page.text, url: page.url });
    } catch (error) {
      failures.push(`${input}: ${error.message}`);
    }
  }
  if (!docs.length) throw new Error(failures[0] || 'Không đọc được URL nào');
  return { docs, warning: failures.length ? `${failures.length} URL lỗi. ${failures.slice(0, 3).join(' | ')}` : null };
}

export async function crawlSitemap(sitemapUrl, { maxUrls = 80 } = {}) {
  const docs = [];
  const failures = [];
  const sitemapQueue = [sitemapUrl];
  const visitedSitemaps = new Set();
  const pageUrls = [];
  const origin = new URL(sitemapUrl).origin;
  while (sitemapQueue.length && visitedSitemaps.size < 8 && pageUrls.length < maxUrls) {
    const current = sitemapQueue.shift();
    if (visitedSitemaps.has(current)) continue;
    visitedSitemaps.add(current);
    try {
      const response = await fetchPublic(current, { accept: 'application/xml,text/xml,text/plain', maxBytes: 2_000_000, sameOrigin: origin });
      if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
      const xml = cheerio.load(response.text, { xmlMode: true });
      const locs = xml('loc').map((_, el) => xml(el).text().trim()).get().filter(Boolean);
      const isIndex = xml('sitemapindex').length > 0;
      for (const loc of locs) {
        let url;
        try { url = new URL(loc, current); } catch { continue; }
        if (url.origin !== origin) continue;
        if (isIndex || /\.xml(?:$|\?)/i.test(url.pathname + url.search)) sitemapQueue.push(url.href);
        else pageUrls.push(url.href);
        if (pageUrls.length >= maxUrls) break;
      }
    } catch (error) {
      failures.push(`${current}: ${error.message}`);
    }
  }
  const unique = [...new Set(pageUrls)].slice(0, maxUrls);
  for (const url of unique) {
    try {
      const page = await fetchPageAsDocument(url, { sameOrigin: origin });
      if (page.text.length >= 40) docs.push({ title: page.title, text: page.text, url: page.url });
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
    }
  }
  if (!docs.length) throw new Error(failures[0] || 'Sitemap không có trang nào đọc được');
  return { docs, warning: failures.length ? `${failures.length} URL lỗi. ${failures.slice(0, 3).join(' | ')}` : null };
}
