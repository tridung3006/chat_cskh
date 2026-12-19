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
  assert.equal(result.analysis.hasTransparency, false);
  assert.equal(result.analysis.sourceHasTransparency, false);
  await assert.rejects(() => processLogoImage(Buffer.from('not an image at all and long enough'), 'image/png'), /không khớp định dạng/);
  await assert.rejects(() => processLogoImage(Buffer.alloc(2 * 1024 * 1024 + 1, 1), 'image/png'), /2 MB/);
  await assert.rejects(() => processLogoImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/gif'), /Chỉ chấp nhận/);
  await assert.rejects(() => processLogoImage(Buffer.from('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg/>'), 'image/svg+xml'), /DOCTYPE|ENTITY/);
});

test('Opaque PNG with an alpha channel is never trimmed, keyed or recolored; white-square artwork is warned as opaque', async () => {
  const opaqueRgba = await sharp({ create: { width: 300, height: 180, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 255 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect x="88" y="35" width="124" height="110" rx="18" fill="#1666d6"/><circle cx="150" cy="90" r="25" fill="#ffffff"/></svg>'), left: 0, top: 0 }])
    .png().toBuffer();
  assert.equal((await sharp(opaqueRgba).metadata()).hasAlpha, true, 'input has an alpha channel, but every pixel is opaque');
  const opaque = await processLogoImage(opaqueRgba, 'image/png');
  assert.equal(opaque.analysis.sourceHasTransparency, false);
  assert.equal(opaque.analysis.hasTransparency, false);
  assert.equal(opaque.analysis.trimmed, false, 'opaque alpha-channel PNG must keep its original white background/canvas');
  assert.equal(opaque.analysis.originalWidth, 300);
  assert.equal(opaque.analysis.originalHeight, 180);
  assert.equal(opaque.width, 256);
  assert.equal(opaque.height, 154);
  const opaquePixels = await sharp(opaque.buffer).raw().toBuffer({ resolveWithObject: true });
  const corner = (0 * opaquePixels.info.width + 0) * opaquePixels.info.channels;
  assert.deepEqual([...opaquePixels.data.subarray(corner, corner + 4)], [255, 255, 255, 255], 'white background pixels are preserved untouched');

  const whiteSquare = await sharp({ create: { width: 256, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp({ create: { width: 180, height: 180, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 255 } } }).png().toBuffer(), left: 38, top: 38 }])
    .png().toBuffer();
  const squared = await processLogoImage(whiteSquare, 'image/png');
  assert.equal(squared.analysis.sourceHasTransparency, true, 'source has a transparent outer canvas');
  assert.equal(squared.analysis.trimmed, true);
  assert.equal(squared.width, 180);
  assert.equal(squared.height, 180);
  assert.equal(squared.analysis.hasTransparency, false, 'the opaque white artwork fills its trimmed button area and must trigger the Admin warning');
});

test('PNG logos of varied size/aspect/alpha keep ratio, stay within 256px, and never get enlarged', async () => {
  const cases = [
    { name: 'wide', canvas: [480, 180], shape: '<ellipse cx="240" cy="90" rx="180" ry="55" fill="#b83267"/>', expectedRatio: 360 / 110, alpha: true },
    { name: 'tall', canvas: [180, 480], shape: '<ellipse cx="90" cy="240" rx="55" ry="180" fill="#0f7a45"/>', expectedRatio: 110 / 360, alpha: true },
    { name: 'tiny', canvas: [36, 36], shape: '<circle cx="18" cy="18" r="16" fill="#7c3aed"/>', expectedRatio: 1, alpha: true },
    { name: 'small-wide', canvas: [90, 40], shape: '<rect x="5" y="5" width="80" height="30" rx="8" fill="#1f4ed8"/>', expectedRatio: 80 / 30, alpha: true }
  ];
  for (const item of cases) {
    const png = await sharp({ create: { width: item.canvas[0], height: item.canvas[1], channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${item.canvas[0]}" height="${item.canvas[1]}">${item.shape}</svg>`), left: 0, top: 0 }])
      .png().toBuffer();
    const result = await processLogoImage(png, 'image/png');
    assert.ok(result.width <= 256 && result.height <= 256, `${item.name}: output ≤256px`);
    assert.ok(result.width <= item.canvas[0] && result.height <= item.canvas[1], `${item.name}: no upscaling`);
    assert.ok(pngSignature(result.buffer));
    assert.equal(result.mime, 'image/png');
    assert.equal(result.analysis.hasTransparency, true, `${item.name}: transparency preserved`);
    assert.ok(result.analysis.sourceHasTransparency, `${item.name}: source transparency detected`);
    assert.ok(Math.abs(result.width / result.height - item.expectedRatio) < 0.08, `${item.name}: ratio preserved (${result.width}×${result.height})`);
    const actual = await sharp(result.buffer).metadata();
    assert.equal(actual.hasAlpha, true);
    assert.ok(actual.width === result.width && actual.height === result.height);
    if (item.name === 'tiny') {
      assert.ok(result.width <= 36 && result.width === result.analysis.trimmedWidth, 'small icon is trimmed lightly and never upscaled/blurred');
      assert.ok(result.analysis.trimmedWidth < 36, 'transparent margin of the circle is trimmed');
    }
  }
});

test('Transparent PNG white details are preserved; only the transparent outer canvas is trimmed', async () => {
  const transparent = await sharp({ create: { width: 260, height: 260, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260"><circle cx="130" cy="130" r="95" fill="#2563eb"/><rect x="88" y="117" width="84" height="26" rx="6" fill="#ffffff"/></svg>'), left: 0, top: 0 }])
    .png().toBuffer();
  const result = await processLogoImage(transparent, 'image/png');
  assert.equal(result.analysis.hasTransparency, true);
  assert.equal(result.analysis.sourceHasTransparency, true);
  const raw = await sharp(result.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = raw;
  const at = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 4)];
  const c = [Math.floor(info.width / 2), Math.floor(info.height / 2)];
  assert.deepEqual(at(c[0], c[1]), [255, 255, 255, 255], 'opaque white detail inside transparent logo is preserved untouched');
  assert.ok(at(Math.floor(info.width * 0.27), Math.floor(info.height * 0.27))[2] > 150, 'original blue logo color is preserved');
  const corner = at(0, 0);
  assert.equal(corner[3], 0, 'transparent canvas outside the trimmed logo remains transparent');
});
