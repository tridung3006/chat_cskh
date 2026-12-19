const STOP_WORDS = new Set([
  'la', 'va', 'cua', 'cho', 'voi', 'mot', 'cac', 'nhung', 'duoc', 'khong', 'co', 'the', 'nay', 'do',
  'toi', 'ban', 'minh', 'chung', 'thi', 'ma', 'o', 'tai', 'tu', 'den', 've', 'trong', 'ngoai', 'khi',
  'hay', 'hoac', 'neu', 'de', 'bi', 'boi', 'da', 'dang', 'se', 'roi', 'nhe', 'a', 'ah', 'oi',
  'nhu', 'nao', 'gi', 'vay', 'nhi',
  'the', 'and', 'or', 'is', 'are', 'of', 'to', 'for', 'in', 'on', 'at', 'a', 'an', 'the', 'do', 'does',
  'i', 'you', 'we', 'it', 'this', 'that', 'with', 'can', 'could', 'would', 'please'
]);

export function normalizeForSearch(value) {
  return String(value || '')
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .normalize('NFC');
}

export function tokenize(value) {
  return normalizeForSearch(value).match(/[a-z0-9]{2,}/g) || [];
}

export function queryTokens(value) {
  const tokens = tokenize(value).filter(token => !STOP_WORDS.has(token));
  return [...new Set(tokens.length ? tokens : tokenize(value))];
}

export function splitText(value, size = 1100, overlap = 150, minLength = 80) {
  const input = String(value || '').replace(/\0/g, '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!input) return [];
  if (input.length <= size) return input.length >= minLength ? [input] : [];
  const chunks = [];
  let start = 0;
  while (start < input.length) {
    let end = Math.min(input.length, start + size);
    if (end < input.length) {
      const boundary = input.lastIndexOf('\n', end);
      const sentence = input.lastIndexOf('. ', end);
      if (boundary > start + size * 0.55) end = boundary;
      else if (sentence > start + size * 0.55) end = sentence + 1;
    }
    const part = input.slice(start, end).trim();
    if (part.length >= minLength) chunks.push(part);
    if (end >= input.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
