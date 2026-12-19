import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, escapeHtml, safeMarkdownHref } from '../shared/markdown.js';
import { normalizeForSearch, tokenize, queryTokens, splitText } from '../server/text.js';

test('markdown renderer chặn HTML thô và URL nguy hiểm', () => {
  const html = renderMarkdown('<script>alert(1)</script> **đậm** [xấu](javascript:alert(1)) [tốt](https://example.com/a?b=1&c=2)');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<strong>đậm</strong>'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('href="https://example.com/a?b=1&amp;c=2"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});

test('markdown hỗ trợ danh sách, code và tiêu đề an toàn', () => {
  const html = renderMarkdown('# Tiêu đề\n\n- Một\n- Hai\n\n```js\nconst x = "<b>";\n```\n\n1. A\n2. B');
  assert.ok(html.includes('<h1>Tiêu đề</h1>'));
  assert.ok(html.includes('<ul><li>Một</li><li>Hai</li></ul>'));
  assert.ok(html.includes('<pre><code data-lang="js">'));
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(html.includes('<ol><li>A</li><li>B</li></ol>'));
});

test('escapeHtml và safeMarkdownHref xử lý đầu vào xấu', () => {
  assert.equal(escapeHtml('<img src=x onerror=1>'), '&lt;img src=x onerror=1&gt;');
  assert.equal(safeMarkdownHref('javascript:alert(1)'), null);
  assert.equal(safeMarkdownHref('data:text/html,<script>'), null);
  assert.equal(safeMarkdownHref('mailto:hello@example.com'), 'mailto:hello@example.com');
  assert.equal(safeMarkdownHref('https://example.com/x'), 'https://example.com/x');
});

test('chuẩn hóa tiếng Việt có dấu và không dấu cho tìm kiếm', () => {
  assert.equal(normalizeForSearch('Chính sách Đổi trả'), normalizeForSearch('chinh sach doi tra'));
  assert.deepEqual(tokenize('Chính sách đổi trả'), tokenize('chinh sach doi tra'));
  assert.ok(queryTokens('Chính sách đổi trả như thế nào?').includes('doi'));
  assert.ok(queryTokens('Chính sách đổi trả như thế nào?').includes('tra'));
  assert.ok(!queryTokens('Chính sách đổi trả như thế nào?').includes('nhu'));
});

test('splitText tạo đoạn có giới hạn và không bỏ nội dung ngắn', () => {
  const chunks = splitText('một '.repeat(600), 400, 50, 20);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 400));
  assert.deepEqual(splitText('quá ngắn', 100, 10, 20), []);
  assert.equal(splitText('Đủ dài để trở thành một đoạn kiến thức có ý nghĩa.', 100, 0, 10).length, 1);
});
