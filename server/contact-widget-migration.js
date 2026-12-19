import { db, getSetting, setSetting } from './db.js';
import { buildContactWidgetFromAppearance } from '../shared/contact-widget.js';

// Nâng cấp cấu hình các chatbot đã tồn tại lên schema contactWidget mà vẫn giữ nguyên
// hành vi AI hiện tại (mode ai_chat). Chỉ chạy một lần, idempotent và không xóa dữ liệu.
export function migrateContactWidgetConfigs({ quiet = false } = {}) {
  if (Number(getSetting('contact_widget_migration_version', 0)) >= 1) return { migrated: false, skipped: true };
  let drafts = 0, versions = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of db.prepare('SELECT c.bot_id, c.draft_json FROM bot_configs c').all()) {
      let cfg;
      try { cfg = JSON.parse(row.draft_json); } catch { continue; }
      if (!cfg?.appearance || cfg.appearance.contactWidget) continue;
      cfg.appearance.contactWidget = buildContactWidgetFromAppearance(cfg.appearance, { mode: 'ai_chat' });
      db.prepare('UPDATE bot_configs SET draft_json = ? WHERE bot_id = ?').run(JSON.stringify(cfg), row.bot_id);
      drafts++;
    }
    for (const row of db.prepare('SELECT id, config_json FROM bot_config_versions').all()) {
      let cfg;
      try { cfg = JSON.parse(row.config_json); } catch { continue; }
      if (!cfg?.appearance || cfg.appearance.contactWidget) continue;
      cfg.appearance.contactWidget = buildContactWidgetFromAppearance(cfg.appearance, { mode: 'ai_chat' });
      db.prepare('UPDATE bot_config_versions SET config_json = ? WHERE id = ?').run(JSON.stringify(cfg), row.id);
      versions++;
    }
    setSetting('contact_widget_migration_version', 1);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
  if (!quiet) console.info(JSON.stringify({ event: 'contact_widget_migration', drafts, versions }));
  return { migrated: true, drafts, versions };
}
