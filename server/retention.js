import { db, nowIso } from './db.js';
import { purgeExpiredAnswerCache } from './answer-cache.js';
import { purgeExpiredLeads } from './lead-service.js';

export function purgeExpiredConversations() {
  const bots = db.prepare('SELECT id, retention_days FROM bots').all();
  let total = 0;
  for (const bot of bots) {
    const cutoff = new Date(Date.now() - Math.max(1, bot.retention_days || 90) * 86400000).toISOString();
    const result = db.prepare('DELETE FROM conversations WHERE bot_id = ? AND is_playground = 0 AND last_message_at < ?').run(bot.id, cutoff);
    total += result.changes;
  }
  db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(Math.floor(Date.now() / 1000) - 3600);
  purgeExpiredAnswerCache();
  purgeExpiredLeads();
  return total;
}
