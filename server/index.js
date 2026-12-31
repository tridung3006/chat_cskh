import { config } from './config.js';
import { app } from './app.js';
import { recoverInterruptedJobs } from './knowledge.js';
import { purgeExpiredConversations } from './retention.js';
import { cleanupRateLimits } from './security.js';
import { runLegacyMigrationIfNeeded } from './legacy-migrate.js';
import { migrateContactWidgetConfigs } from './contact-widget-migration.js';
import { processLeadEmailRetries } from './lead-service.js';

recoverInterruptedJobs();
cleanupRateLimits();
try { migrateContactWidgetConfigs({ quiet: false }); }
catch (error) { console.error(JSON.stringify({ event: 'contact_widget_migration_failed', message: error.message })); }

if (config.autoMigrateLegacy) {
  try {
    const result = await runLegacyMigrationIfNeeded();
    if (result?.migrated) console.info(JSON.stringify({ event: 'legacy_migration', botId: result.botId, sources: result.sources }));
  } catch (error) {
    console.error(JSON.stringify({ event: 'legacy_migration_failed', message: error.message }));
  }
}

try { purgeExpiredConversations(); } catch (error) { console.error(JSON.stringify({ event: 'retention_failed', message: error.message })); }
setInterval(() => {
  try { purgeExpiredConversations(); } catch (error) { console.error(JSON.stringify({ event: 'retention_failed', message: error.message })); }
}, 6 * 3_600_000).unref();

processLeadEmailRetries().catch(() => { console.error(JSON.stringify({ event: 'lead_email_retry_failed' })); });
setInterval(() => {
  processLeadEmailRetries().catch(() => { console.error(JSON.stringify({ event: 'lead_email_retry_failed' })); });
}, config.leadEmailRetryIntervalMs).unref();

const server = app.listen(config.port, '127.0.0.1', () => {
  console.info(`Chat Studio đang lắng nghe tại http://127.0.0.1:${config.port} (${config.nodeEnv})`);
});

function shutdown(signal) {
  console.info(`Nhận ${signal}, đang dừng máy chủ...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
