// Mock OpenAI-compatible endpoint dùng cho phát triển giao diện và kiểm thử thủ công.
// Không dùng trong production. Chạy: node scripts/dev-mock-provider.mjs
import http from 'node:http';

const port = Number(process.env.MOCK_AI_PORT || 3199);
let count = 0;

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (error) { reject(error); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && /\/models$/.test(req.url || '')) {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'mock-model' }, { id: 'mock-model-pro' }] })); return;
  }
  if (req.method !== 'POST' || !/\/chat\/completions$/.test(req.url || '')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return; }
  try {
    const body = await readJson(req); count++;
    const lastUser = [...body.messages].reverse().find(message => message.role === 'user')?.content || '';
    const system = body.messages.find(message => message.role === 'system')?.content || '';
    const answer = `Phản hồi thử nghiệm từ mock AI. Tôi đã nhận câu hỏi: “${String(lastUser).slice(0, 180)}”. Đây là câu trả lời mẫu để kiểm thử luồng hiển thị, nguồn RAG, thời gian và token.`;
    const usage = { prompt_tokens: 120 + Math.floor(system.length / 20), completion_tokens: 40, total_tokens: 160 + Math.floor(system.length / 20) };
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const chunks = answer.match(/.{1,24}/gs) || [answer];
      let index = 0;
      const timer = setInterval(() => {
        if (index < chunks.length) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[index++] } }] })}\n\n`);
        } else {
          clearInterval(timer);
          if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
          res.write('data: [DONE]\n\n'); res.end();
        }
      }, 18);
      req.on('close', () => clearInterval(timer));
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer } }], usage }));
    }
  } catch {
    res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'Invalid request' } }));
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Mock AI provider listening on http://127.0.0.1:${port}/v1`));
