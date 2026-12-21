#!/usr/bin/env node
// Compare a k6 compact summary against the recent baseline runs and fail on
// regression.
//
// Usage: node perf/compare.js <baselines.json> <current.json>
//
// baselines.json holds the last few passing runs ({"runs": [...]}, newest
// last; see promote.js). The baseline for an endpoint is the median of those
// runs, so one unusually fast or slow run cannot fail the gate on its own.
//
// The load runs from a GitHub-hosted runner, so every p95 includes the
// network between the runner and AWS, which varies from run to run. Each run
// also measures a "control" endpoint (GET /version, no database or cache
// work), and endpoints are compared on p95 minus that run's control p95. That
// is an approximation (a difference of percentiles), good enough to cancel
// most of a network offset; the median absorbs what is left.
//
// An endpoint regresses when its adjusted p95 is both
//   - more than TOLERANCE (default 20%) slower than the baseline median, and
//   - more than NOISE_FLOOR_MS (default 25 ms) slower in absolute terms.
// The error rate must not exceed MAX_ERROR_RATE (default 1%).
//
// Only runs with the same load profile (PROFILE in load.js) are comparable.
// With none, only the error rate is checked and this run starts the window.
//
// Writes a Markdown table to $GITHUB_STEP_SUMMARY when it is set.

const fs = require('fs');

const [baselinesPath, currentPath] = process.argv.slice(2);
if (!baselinesPath || !currentPath) {
  console.error('usage: compare.js <baselines.json> <current.json>');
  process.exit(2);
}

const tolerance = Number(process.env.TOLERANCE || 0.2);
const noiseFloor = Number(process.env.NOISE_FLOOR_MS || 25);
const maxErrorRate = Number(process.env.MAX_ERROR_RATE || 0.01);
const CONTROL = 'control';

const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
let runs = [];
if (fs.existsSync(baselinesPath)) {
  const stored = JSON.parse(fs.readFileSync(baselinesPath, 'utf8'));
  runs = Array.isArray(stored.runs) ? stored.runs : [stored];
}
const comparable = runs.filter(
  (r) => r.profile === current.profile && r.p95_ms?.[CONTROL] !== undefined,
);

const median = (values) => {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const adjusted = (run, name) => Math.max(run.p95_ms[name] - (run.p95_ms[CONTROL] ?? 0), 0);
const fmt = (n) => (n === undefined ? '-' : `${Math.round(n * 10) / 10}`);

const rows = [];
let failed = false;

if (comparable.length > 0) {
  rows.push(
    `| ${CONTROL} (network) | ${fmt(median(comparable.map((r) => r.p95_ms[CONTROL])))} | ${fmt(current.p95_ms[CONTROL])} | | info |`,
  );
}
for (const [name, nowRaw] of Object.entries(current.p95_ms || {})) {
  if (name === CONTROL) continue;
  const now = adjusted(current, name);
  const history = comparable.filter((r) => r.p95_ms[name] !== undefined).map((r) => adjusted(r, name));
  if (history.length === 0) {
    rows.push(`| ${name} | - | ${fmt(nowRaw)} (${fmt(now)}) | | new |`);
    continue;
  }
  const before = median(history);
  const diff = now - before;
  const pct = before > 0 ? diff / before : 0;
  const regressed = pct > tolerance && diff > noiseFloor;
  failed = failed || regressed;
  rows.push(
    `| ${name} | ${fmt(before)} | ${fmt(nowRaw)} (${fmt(now)}) | ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} ms (${(pct * 100).toFixed(0)}%) | ${regressed ? 'REGRESSION' : 'ok'} |`,
  );
}

const errorRate = current.error_rate;
if (errorRate !== null && errorRate !== undefined && errorRate > maxErrorRate) {
  failed = true;
}

const report = [
  `### Performance check (profile ${current.profile ?? 'unknown'})`,
  '',
  comparable.length > 0
    ? `Baseline: median of the last ${comparable.length} passing run(s). All values are p95 in ms; ` +
      'endpoint values are minus the control (network) p95, with the raw current p95 in front.'
    : 'No comparable baseline runs (none yet, or the load profile changed): only the error rate is checked, ' +
      'and this run starts the baseline window.',
  '',
  '| endpoint | baseline p95 (ms) | current p95 (ms) | change | result |',
  '|---|---|---|---|---|',
  ...rows,
  '',
  `Error rate: ${((errorRate ?? 0) * 100).toFixed(2)}% (limit ${(maxErrorRate * 100).toFixed(2)}%). ` +
    `Throughput: ${current.rps} req/s. Tolerance: +${tolerance * 100}% and +${noiseFloor} ms.`,
  '',
  failed ? '**Result: regression detected**' : '**Result: pass**',
].join('\n');

console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}
process.exit(failed ? 1 : 0);
