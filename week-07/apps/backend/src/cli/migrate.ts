import { loadConfig } from "../config.js";
import { AppDatabase } from "../db.js";

function main() {
  const config = loadConfig();
  const appDb = new AppDatabase(config.databasePath);
  try {
    const applied = appDb.migrate();
    appDb.seedDemoUsers();
    console.log(`[OK] SQLite database ready: ${config.databasePath}`);
    console.log(`[OK] Applied migrations: ${applied.join(", ")}`);
    console.log(`[OK] Demo roles seeded (idempotent): demo-organiser, demo-attendee, demo-merchant`);
  } finally {
    appDb.close();
  }
}

try {
  main();
} catch (err) {
  console.error("Migration failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
