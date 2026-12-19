import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { contrastRatio, hexToRgb, mixHex, pickTextColor, rgbToHex } from '../shared/contact-widget.js';

const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const ALLOWED_SVG_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'title', 'desc']);
const ALLOWED_SVG_ATTRS = new Set([
  'xmlns', 'xmlns:xlink', 'viewbox', 'width', 'height', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'opacity', 'transform', 'd', 'points', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'offset',
  'stop-color', 'stop-opacity', 'id', 'gradientunits', 'gradienttransform', 'clippathunits', 'preserveaspectratio', 'version', 'role', 'aria-label'
]);

// Chỉ giữ các thẻ hình học cơ bản; loại bỏ script, foreignObject, ảnh ngoài, event handler,
// style và href ra ngoài tài liệu. SVG sau đó được rasterize thành PNG nên không bao giờ
// được phục vụ nguyên bản cho trình duyệt.
export function sanitizeSvg(input) {
  const source = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('SVG chứa DOCTYPE/ENTITY không được cho phép.');
  if (!/<svg[\s>]/i.test(source)) throw new Error('Tệp SVG không hợp lệ.');
  const $ = cheerio.load(source, { xmlMode: true, decodeEntities: false });
  const root = $('svg').first();
  if (!root.length) throw new Error('Không tìm thấy thẻ svg.');
  $('*').each((_index, element) => {
    const $el = $(element);
    if (!element.tagName) return;
    const tag = String(element.tagName).toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag)) { $el.remove(); return; }
    for (const attr of Object.keys(element.attribs || {})) {
      const name = attr.toLowerCase();
      if (name.startsWith('on') || name === 'style' || name === 'class') { $el.removeAttr(attr); continue; }
      if (name === 'href' || name === 'xlink:href') {
        if (!String(element.attribs[attr] || '').trim().startsWith('#')) $el.removeAttr(attr);
        continue;
      }
      if (!ALLOWED_SVG_ATTRS.has(name)) $el.removeAttr(attr);
      const attrValue = String(element.attribs[attr] || '');
      // Cho phép url(#localId) để tham chiếu gradient/mask nội bộ; loại mọi URL ngoài và javascript:.
      if (/javascript:/i.test(attrValue) || (/url\s*\(/i.test(attrValue) && !/^url\(\s*['"]?#[A-Za-z0-9_.:-]+['"]?\s*\)$/i.test(attrValue.trim()))) $el.removeAttr(attr);
    }
  });
  // Cheerio có thể chuẩn hóa case của tên attribute; giữ một số thuộc tính SVG cần thiết.
  const output = $.xml();
  if (!/<svg[\s>]/i.test(output) || /<script|<foreignObject|on\w+\s*=|javascript:/i.test(output)) throw new Error('Không thể làm sạch SVG an toàn.');
  return Buffer.from(output, 'utf8');
}

function validateRaster(input, mime) {
  if (!Buffer.isBuffer(input) || input.length < 12) return false;
  if (mime === 'image/png') return input[0] === 0x89 && input[1] === 0x50 && input[2] === 0x4e && input[3] === 0x47;
  if (mime === 'image/jpeg') return input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
  if (mime === 'image/webp') return input.subarray(0, 4).toString('ascii') === 'RIFF' && input.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

function analyzePixels(data, info) {
  const { channels, width, height } = info;
  const buckets = new Map();
  let sumAlpha = 0, sumR = 0, sumG = 0, sumB = 0, visible = 0, transparent = 0;
  for (let offset = 0; offset < data.length; offset += channels) {
    const r = data[offset], g = data[offset + 1], b = data[offset + 2], a = channels === 4 ? data[offset + 3] : 255;
    if (a <= 20) { transparent++; continue; }
    visible++; sumAlpha += a; sumR += r * a; sumG += g * a; sumB += b * a;
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const item = buckets.get(key) || { weight: 0, r: 0, g: 0, b: 0 };
    item.weight += a; item.r += r * a; item.g += g * a; item.b += b * a; buckets.set(key, item);
  }
  if (!visible) throw new Error('Ảnh không có nội dung hiển thị.');
  const dominantBucket = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
  const dominantColor = rgbToHex({ r: dominantBucket.r / dominantBucket.weight, g: dominantBucket.g / dominantBucket.weight, b: dominantBucket.b / dominantBucket.weight });
  const averageColor = rgbToHex({ r: sumR / sumAlpha, g: sumG / sumAlpha, b: sumB / sumAlpha });
  const candidates = [dominantColor, averageColor, mixHex(dominantColor, '#000000', 0.82), mixHex(dominantColor, '#ffffff', 0.88), '#111827', '#ffffff'];
  let suggestedBackgroundColor = '#111827', best = -1;
  for (const candidate of candidates) {
    const score = contrastRatio(candidate, dominantColor) + contrastRatio(candidate, averageColor) * 0.25;
    if (score > best) { best = score; suggestedBackgroundColor = candidate; }
  }
  const suggestedTextColor = pickTextColor(suggestedBackgroundColor);
  const transparentRatio = Math.round(transparent / (width * height) * 1000) / 1000;
  return {
    dominantColor, averageColor, suggestedBackgroundColor, suggestedTextColor,
    contrastWithDominant: Math.round(contrastRatio(suggestedBackgroundColor, dominantColor) * 100) / 100,
    contrastText: Math.round(contrastRatio(suggestedBackgroundColor, suggestedTextColor) * 100) / 100,
    hasTransparency: transparent > 0 && transparentRatio >= 0.002, transparentRatio
  };
}

export async function processLogoImage(input, mime) {
  if (!ALLOWED_MIME.has(mime)) throw new Error('Chỉ chấp nhận PNG, JPG, JPEG, WebP hoặc SVG.');
  if (!Buffer.isBuffer(input) || !input.length) throw new Error('Ảnh rỗng.');
  if (input.length > 2 * 1024 * 1024) throw new Error('Ảnh vượt quá 2 MB.');
  let source = input;
  if (mime === 'image/svg+xml') source = sanitizeSvg(input);
  else if (!validateRaster(input, mime)) throw new Error('Nội dung tệp không khớp định dạng ảnh.');
  let pipeline;
  let originalMeta;
  try {
    pipeline = sharp(source, { limitInputPixels: 16_000_000, density: 72, animated: false });
    originalMeta = await pipeline.metadata();
    if (!originalMeta.width || !originalMeta.height || originalMeta.width > 5000 || originalMeta.height > 5000) throw new Error('Kích thước ảnh vượt quá giới hạn (tối đa 5000 px mỗi cạnh).');
  } catch (error) { throw new Error(error.message || 'Không đọc được file ảnh.'); }

  // Chỉ trim khi pixel thực sự trong suốt. PNG có alpha channel nhưng alpha=255 khắp ảnh
  // (ví dụ ảnh nền trắng) không được trim/đổi màu, vì đó là nội dung ảnh do admin tải lên.
  let rotated;
  try {
    rotated = await sharp(source, { limitInputPixels: 16_000_000, density: mime === 'image/svg+xml' ? 192 : 72, animated: false }).rotate().png().toBuffer();
    const meta = await sharp(rotated).metadata();
    const beforeProbe = await sharp(rotated).ensureAlpha().resize(64, 64, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    const sourceHasTransparency = analyzePixels(beforeProbe.data, beforeProbe.info).hasTransparency;
    let trimmed = rotated, trimmedWidth = meta.width, trimmedHeight = meta.height, trimmedEnabled = false;
    if (sourceHasTransparency) {
      try {
        const trimResult = await sharp(rotated).trim({ threshold: 12 }).png().toBuffer({ resolveWithObject: true });
        if (trimResult.info.width >= 4 && trimResult.info.height >= 4 && (trimResult.info.width < meta.width || trimResult.info.height < meta.height)) {
          trimmed = trimResult.data; trimmedWidth = trimResult.info.width; trimmedHeight = trimResult.info.height; trimmedEnabled = true;
        }
      } catch {}
    }
    const finalResult = await sharp(trimmed).resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    const raw = await sharp(finalResult.data).ensureAlpha().resize(64, 64, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    const analysis = analyzePixels(raw.data, raw.info);
    return {
      buffer: finalResult.data, mime: 'image/png', ext: 'png',
      width: finalResult.info.width, height: finalResult.info.height,
      analysis: {
        originalWidth: originalMeta.width, originalHeight: originalMeta.height,
        trimmedWidth, trimmedHeight, trimmed: trimmedEnabled,
        sourceHasTransparency,
        width: finalResult.info.width, height: finalResult.info.height, ...analysis
      }
    };
  } catch (error) {
    throw new Error(error.message || 'Không xử lý được ảnh.');
  }
}

export { ALLOWED_MIME as PROCESSABLE_IMAGE_TYPES };
