import path from 'node:path';
import { Worker } from 'node:worker_threads';

export const ALLOWED_FILE_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.csv', '.xlsx', '.md', '.markdown']);

export function validateFileSignature(ext, buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return false;
  if (ext === '.pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (ext === '.docx' || ext === '.xlsx') return buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (['.txt', '.csv', '.md', '.markdown'].includes(ext)) {
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    return !sample.includes(0);
  }
  return false;
}

export function parseDocumentInWorker(ext, buffer, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./file-parser-worker.js', import.meta.url), {
      workerData: { ext, data: buffer },
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 24, stackSizeMb: 4 }
    });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('Quá thời gian xử lý tệp.')), timeoutMs);
    worker.once('message', message => {
      if (message?.error) finish(new Error(message.error));
      else finish(null, { text: String(message.text || ''), truncated: Boolean(message.truncated) });
    });
    worker.once('error', error => finish(new Error(`Không xử lý được tệp: ${error.message}`)));
    worker.once('exit', code => {
      if (!settled && code !== 0) finish(new Error('Tiến trình đọc tệp dừng bất thường.'));
    });
  });
}
