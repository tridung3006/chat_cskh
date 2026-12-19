import { parentPort, workerData } from 'node:worker_threads';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import readXlsxFile from 'read-excel-file/node';

const MAX_CHARS = 1_200_000;

async function parse(ext, buffer) {
  if (ext === '.pdf') return (await pdfParse(buffer, { max: 300 })).text;
  if (ext === '.docx') return (await mammoth.extractRawText({ buffer })).value;
  if (ext === '.xlsx') {
    const parts = [];
    for (const { sheet, data } of await readXlsxFile(buffer)) {
      parts.push(`## ${sheet}`);
      for (const row of data) {
        const cells = row.map(value => {
          if (value === null || value === undefined) return '';
          if (value instanceof Date) return value.toISOString().slice(0, 10);
          return String(value);
        });
        const line = cells.map(value => value.replace(/\s+/g, ' ').trim()).join(' | ').trim();
        if (line.replace(/\|/g, '').trim()) parts.push(line);
      }
    }
    return parts.join('\n');
  }
  throw new Error('Unsupported extension');
}

try {
  const { ext, data } = workerData;
  let text = ext === '.txt' || ext === '.md' || ext === '.markdown' || ext === '.csv'
    ? Buffer.from(data).toString('utf8').replace(/^\uFEFF/, '')
    : await parse(ext, Buffer.from(data));
  text = String(text || '').replace(/\0/g, '').replace(/\r\n/g, '\n').trim();
  if (!text) parentPort.postMessage({ error: 'Tài liệu không có nội dung văn bản.' });
  else parentPort.postMessage({ text: text.slice(0, MAX_CHARS), truncated: text.length > MAX_CHARS });
} catch (error) {
  parentPort.postMessage({ error: 'Không đọc được tài liệu. Tệp có thể bị hỏng, được mã hóa hoặc sai định dạng.' });
}
