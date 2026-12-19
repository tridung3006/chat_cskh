import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocumentInWorker, validateFileSignature } from '../server/file-parser.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('đọc XLSX nhiều sheet trong worker, giữ tiếng Việt', async () => {
  const buffer = await fs.readFile(path.join(fixtures, 'sample.xlsx'));
  assert.equal(validateFileSignature('.xlsx', buffer), true);
  const result = await parseDocumentInWorker('.xlsx', buffer);
  assert.match(result.text, /Bảng giá/);
  assert.match(result.text, /Áo sơ mi/);
  assert.match(result.text, /350000/);
  assert.match(result.text, /Chính sách/);
  assert.match(result.text, /Trong vòng 30 ngày/);
});

test('đọc DOCX trong worker và từ chối chữ ký tệp không khớp', async () => {
  const buffer = await fs.readFile(path.join(fixtures, 'sample.docx'));
  assert.equal(validateFileSignature('.docx', buffer), true);
  const result = await parseDocumentInWorker('.docx', buffer);
  assert.match(result.text, /Chính sách giao hàng/);
  assert.match(result.text, /2 đến 4 ngày làm việc/);
  assert.equal(validateFileSignature('.pdf', buffer), false);
  assert.equal(validateFileSignature('.xlsx', Buffer.from('not a zip')), false);
});
