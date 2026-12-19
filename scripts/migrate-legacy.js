import { runLegacyMigrationIfNeeded } from '../server/legacy-migrate.js';

try {
  const result = await runLegacyMigrationIfNeeded();
  console.log(JSON.stringify(result, null, 2));
  if (!result.migrated && result.reason === 'no_legacy_settings') {
    console.error('Không tìm thấy data/settings.enc của phiên bản cũ. Hãy sao chép thư mục data cũ vào DATA_DIR trước khi chạy.');
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`Migration thất bại: ${error.message}`);
  process.exitCode = 1;
}
