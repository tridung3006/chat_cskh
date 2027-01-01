import { db } from './db.js';
import { normalizeForSearch, queryTokens, tokenize } from './text.js';

function termFrequency(tokens) {
  const map = new Map();
  for (const token of tokens) map.set(token, (map.get(token) || 0) + 1);
  return map;
}

export function searchBotKnowledge(bot, query, limit = 6) {
  if (!bot?.id || !bot.active_kb_generation) return [];
  const terms = queryTokens(query);
  if (!terms.length) return [];
  const rows = db.prepare(`SELECT c.id, c.source_id, c.title, c.url, c.content, c.official, s.name AS source_name, s.type AS source_type
    FROM knowledge_chunks c LEFT JOIN knowledge_sources s ON s.id = c.source_id
    WHERE c.bot_id = ? AND c.generation_id = ?`).all(bot.id, bot.active_kb_generation);
  if (!rows.length) return [];
  const prepared = rows.map(row => {
    const titleTokens = tokenize(row.title);
    const bodyTokens = tokenize(row.content);
    const all = [...titleTokens, ...bodyTokens];
    return {
      row,
      titleTf: termFrequency(titleTokens),
      bodyTf: termFrequency(bodyTokens),
      dl: all.length,
      normalized: normalizeForSearch(`${row.title} ${row.content}`)
    };
  });
  const avgdl = prepared.reduce((sum, item) => sum + item.dl, 0) / prepared.length || 1;
  const N = prepared.length;
  const df = new Map(terms.map(term => [term, 0]));
  for (const item of prepared) {
    for (const term of terms) {
      if (item.titleTf.has(term) || item.bodyTf.has(term)) df.set(term, df.get(term) + 1);
    }
  }
  const phrase = normalizeForSearch(String(query || '').trim());
  const k1 = 1.4;
  const b = 0.72;
  return prepared.map(item => {
    let score = 0;
    for (const term of terms) {
      const titleTf = item.titleTf.get(term) || 0;
      const bodyTf = item.bodyTf.get(term) || 0;
      const tf = titleTf * 2.4 + bodyTf;
      if (!tf) continue;
      const n = df.get(term) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * item.dl / avgdl));
    }
    if (phrase.length >= 4 && item.normalized.includes(phrase)) score *= 1.45;
    if (item.row.official) score *= 1.22;
    return {
      id: item.row.id,
      sourceId: item.row.source_id,
      sourceName: item.row.source_name || 'Kiến thức nhập khẩu',
      sourceType: item.row.source_type || 'legacy',
      title: item.row.title,
      url: item.row.url || '',
      content: item.row.content,
      official: Boolean(item.row.official),
      score: Number(score.toFixed(4))
    };
  }).filter(item => item.score > 0.15).sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit));
}

export function ragContext(results) {
  return results.map((item, index) => `[Nguồn ${index + 1} | ${item.title}${item.url ? ` | ${item.url}` : ''}${item.official ? ' | Tài liệu chính thức' : ''}]\n${item.content}`).join('\n\n');
}

function uniqueSourceResults(results) {
  const seen = new Set();
  return (Array.isArray(results) ? results : []).filter(item => {
    const key = item.sourceId ? `source:${item.sourceId}` : `title:${item.title || ''}|${item.url || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function publicSources(results) {
  return uniqueSourceResults(results).map(item => ({
    id: String(item.sourceId || item.id),
    title: item.title,
    url: item.url || '',
    official: Boolean(item.official)
  }));
}

export function adminSources(results) {
  return uniqueSourceResults(results).map(item => ({
    id: String(item.id),
    sourceId: item.sourceId,
    sourceName: item.sourceName,
    sourceType: item.sourceType,
    title: item.title,
    url: item.url || '',
    official: Boolean(item.official),
    score: item.score,
    snippet: item.content.slice(0, 420)
  }));
}
