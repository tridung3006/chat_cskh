export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeMarkdownHref(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') return url.href;
  } catch {}
  return null;
}

function renderInline(raw) {
  const tokens = [];
  const stash = html => `\u0000${tokens.push(html) - 1}\u0000`;
  let text = String(raw ?? '');
  text = text.replace(/`([^`\n]+)`/g, (_match, code) => stash(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    const href = safeMarkdownHref(url);
    if (!href) return escapeHtml(match);
    return stash(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
  });
  text = text.replace(/https?:\/\/[^\s<]+/g, rawUrl => {
    let url = rawUrl; let trailing = '';
    while (/[.,;:!?)]$/.test(url)) { trailing = url.slice(-1) + trailing; url = url.slice(0, -1); }
    const href = safeMarkdownHref(url);
    if (!href) return escapeHtml(rawUrl);
    return stash(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`) + escapeHtml(trailing);
  });
  text = escapeHtml(text);
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  for (let i = 0; i < tokens.length; i++) text = text.replace(`\u0000${i}\u0000`, () => tokens[i]);
  return text;
}

function renderBlocks(source) {
  const lines = String(source || '').replace(/\u0000/g, '').split('\n');
  const out = [];
  let paragraph = [];
  const flushParagraph = () => {
    if (paragraph.length) { out.push(`<p>${paragraph.map(renderInline).join('<br>')}</p>`); paragraph = []; }
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { flushParagraph(); i++; continue; }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i++; continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushParagraph(); out.push('<hr>'); i++; continue; }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph();
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { items.push(`<li>${renderInline(lines[i].replace(/^\s*[-*+]\s+/, ''))}</li>`); i++; }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`); i++; }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(renderInline(lines[i].replace(/^\s*>\s?/, ''))); i++; }
      out.push(`<blockquote>${quote.join('<br>')}</blockquote>`);
      continue;
    }
    paragraph.push(line);
    i++;
  }
  flushParagraph();
  return out.join('');
}

// Trả về HTML đã thoát toàn bộ ký tự nguy hiểm; không cho phép HTML thô từ model hoặc người dùng.
export function renderMarkdown(value) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').replace(/\u0000/g, '');
  const segments = [];
  let cursor = 0;
  const pattern = /```([^\n`]*)\n([\s\S]*?)```/g;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) segments.push({ type: 'text', value: text.slice(cursor, match.index) });
    segments.push({ type: 'code', value: match[2], lang: match[1].trim() });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) segments.push({ type: 'text', value: text.slice(cursor) });
  return segments.map(segment => segment.type === 'code'
    ? `<pre><code${segment.lang ? ` data-lang="${escapeHtml(segment.lang.slice(0, 24))}"` : ''}>${escapeHtml(segment.value.replace(/\n$/, ''))}</code></pre>`
    : renderBlocks(segment.value)).join('');
}
