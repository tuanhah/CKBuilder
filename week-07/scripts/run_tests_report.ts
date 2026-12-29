import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const resultsDir = path.join(root, "results");
fs.mkdirSync(resultsDir, { recursive: true });

const startedAt = new Date().toISOString();
const run = spawnSync(
  process.execPath,
  [
    "--import",
    "tsx",
    "--test",
    "--test-reporter=spec",
    "tests/unit/event_inventory.test.ts",
    "tests/unit/payment_service.test.ts",
    "tests/unit/checkin_security.test.ts",
    "tests/unit/merchant_payment.test.ts",
    "tests/integration/issuance_workflow.test.ts",
    "tests/integration/full_mvp_api.test.ts",
  ],
  {
    cwd: root,
    encoding: "utf8",
  }
);

const stdout = run.stdout || "";
const stderr = run.stderr || "";
process.stdout.write(stdout);
if (stderr) process.stderr.write(stderr);

const parseMetric = (label: string): number => {
  const m = stdout.match(new RegExp(`ℹ ${label} (\\d+)`));
  return m ? Number(m[1]) : 0;
};

const summary = {
  generatedAt: new Date().toISOString(),
  startedAt,
  exitCode: run.status ?? 1,
  note: "Automated unit and integration tests using real SQLite (node:sqlite), real CCC Molecule/signature verification, and mocked Fiber/CKB RPCs (not live Testnet transactions).",
  totals: {
    tests: parseMetric("tests"),
    suites: parseMetric("suites"),
    pass: parseMetric("pass"),
    fail: parseMetric("fail"),
    cancelled: parseMetric("cancelled"),
    skipped: parseMetric("skipped"),
  },
  rawOutput: stdout.trim(),
};

fs.writeFileSync(
  path.join(resultsDir, "test-results.json"),
  JSON.stringify(summary, null, 2) + "\n",
  "utf8"
);
console.log(`\nSaved actual test report to results/test-results.json`);
process.exitCode = run.status ?? 1;
