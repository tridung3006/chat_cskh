import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { processLogoImage, sanitizeSvg } from '../server/image-processor.js';
import { pickTextColor, contrastRatio } from '../shared/contact-widget.js';

const pngSignature = buffer => buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;

test('SVG sanitizer strips scripts, event handlers, foreignObject and external references', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" onload="alert(1)">
    <script>window.pwned = true</script>
    <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
    <a href="https://evil.example"><text>link</text></a>
    <rect width="120" height="120" fill="#1877f2" onclick="alert(2)" style="filter:url(https://evil.example/x)"/>
    <circle cx="60" cy="60" r="30" fill="url(https://evil.example/fill)"/>
    <path d="M10 10h20" stroke="#fff" stroke-width="4"/>
  </svg>`;
  const cleaned = sanitizeSvg(dirty).toString('utf8');
  assert.ok(cleaned.startsWith('<svg'));
  assert.ok(!/<script|foreignObject|<iframe|<a\b|onload|onclick|style=|evil\.example/i.test(cleaned), cleaned);
  assert.match(cleaned, /<rect[^>]*fill="#1877f2"/);
  assert.match(cleaned, /<circle[^>]*cx="60"/);
  assert.match(cleaned, /<path[^>]*d="M10 10h20"/);
  assert.throws(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>'), /DOCTYPE|ENTITY/);
  assert.throws(() => sanitizeSvg('<html></html>'), /SVG|svg/);
});

test('SVG logo upload is sanitized, rasterized to PNG, trimmed and analyzed', async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">
    <defs><linearGradient id="grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e4405f"/><stop offset="1" stop-color="#b83267"/></linearGradient></defs>
    <script>alert('xss')</script>
    <rect width="400" height="200" fill="transparent"/>
    <circle cx="200" cy="100" r="56" fill="url(#grad)"/>
  </svg>`;
  const result = await processLogoImage(Buffer.from(svg), 'image/svg+xml');
  assert.equal(result.mime, 'image/png');
  assert.equal(result.ext, 'png');
  assert.ok(pngSignature(result.buffer));
  assert.equal(result.analysis.originalWidth, 400);
  assert.equal(result.analysis.originalHeight, 200);
  assert.equal(result.analysis.trimmed, true);
  assert.ok(result.analysis.trimmedWidth < result.analysis.originalWidth);
  assert.ok(result.width <= 256 && result.height <= 256);
  assert.ok(result.width > 100 && result.height > 100);
  assert.ok(Math.abs(result.width - result.height) <= 1, 'square circle logo preserves aspect ratio');
  assert.match(result.analysis.dominantColor, /^#[0-9a-f]{6}$/);
  assert.equal(result.analysis.suggestedTextColor, pickTextColor(result.analysis.suggestedBackgroundColor));
  assert.ok(contrastRatio(result.analysis.suggestedBackgroundColor, result.analysis.suggestedTextColor) >= 4.5);
  assert.ok(result.analysis.contrastWithDominant >= 4.4);
  assert.equal(result.analysis.hasTransparency, true);
  const raster = await sharp(result.buffer).metadata();
  assert.equal(raster.format, 'png');
  assert.equal(raster.hasAlpha, true);
  assert.match(result.buffer.toString('latin1'), /PNG.*IHDR/s);
  assert.ok(!result.buffer.toString('utf8').includes('<script'));
});

test('Transparent PNG upload removes empty margins, normalizes size, keeps ratio and suggests contrast', async () => {
  const transparent = await sharp({ create: { width: 360, height: 240, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><ellipse cx="80" cy="50" rx="74" ry="42" fill="#1877f2"/></svg>'), left: 100, top: 70 }])
    .png().toBuffer();
  const result = await processLogoImage(transparent, 'image/png');
  assert.equal(result.analysis.originalWidth, 360);
  assert.equal(result.analysis.originalHeight, 240);
  assert.equal(result.analysis.trimmed, true);
  assert.ok(result.analysis.trimmedWidth < 360 && result.analysis.trimmedWidth > 140);
  assert.ok(result.analysis.trimmedHeight < 240 && result.analysis.trimmedHeight > 80);
  assert.ok(result.width <= 256 && result.height <= 256);
  assert.ok(Math.abs(result.width / result.height - result.analysis.trimmedWidth / result.analysis.trimmedHeight) < 0.03, 'aspect ratio maintained');
  assert.equal(result.analysis.suggestedTextColor, pickTextColor(result.analysis.suggestedBackgroundColor));
  assert.ok(result.analysis.contrastWithDominant > 3);
  assert.ok(result.analysis.hasTransparency);
  assert.ok(pngSignature(result.buffer));
  assert.ok(result.buffer.length < transparent.length, 'optimized PNG is smaller than the original transparent upload');
  assert.equal(result.analysis.dominantColor.length, 7);
});

test('Opaque full-image logo keeps its canvas; bad image payloads and unsafe formats are rejected', async () => {
  const opaque = await sharp({ create: { width: 300, height: 150, channels: 3, background: '#e4405f' } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect x="110" y="45" width="80" height="60" rx="8" fill="#ffffff"/></svg>'), left: 0, top: 0 }])
    .jpeg({ quality: 84 }).toBuffer();
  const result = await processLogoImage(opaque, 'image/jpeg');
  assert.equal(result.analysis.trimmed, false, 'opaque full-bleed artwork is not cropped');
  assert.equal(result.analysis.originalWidth, 300);
  assert.equal(result.analysis.originalHeight, 150);
  assert.equal(result.width, 256);
  assert.equal(result.height, 128);
  await assert.rejects(() => processLogoImage(Buffer.from('not an image at all and long enough'), 'image/png'), /không khớp định dạng/);
  await assert.rejects(() => processLogoImage(Buffer.alloc(2 * 1024 * 1024 + 1, 1), 'image/png'), /2 MB/);
  await assert.rejects(() => processLogoImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/gif'), /Chỉ chấp nhận/);
  await assert.rejects(() => processLogoImage(Buffer.from('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg/>'), 'image/svg+xml'), /DOCTYPE|ENTITY/);
});
