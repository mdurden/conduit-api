#!/usr/bin/env node
// Compare a k6 compact summary against a stored baseline and fail on
// regression.
//
// Usage: node perf/compare.js <baseline.json> <current.json>
//
// An endpoint regresses when its p95 is both
//   - more than TOLERANCE (default 20%) slower than the baseline, and
//   - more than NOISE_FLOOR_MS (default 25 ms) slower in absolute terms.
// The absolute floor stops fast endpoints (5 ms -> 7 ms) from failing on
// noise. The error rate must not exceed MAX_ERROR_RATE (default 1%).
//
// Writes a Markdown table to $GITHUB_STEP_SUMMARY when it is set.

const fs = require('fs');

const [baselinePath, currentPath] = process.argv.slice(2);
if (!baselinePath || !currentPath) {
  console.error('usage: compare.js <baseline.json> <current.json>');
  process.exit(2);
}

const tolerance = Number(process.env.TOLERANCE || 0.2);
const noiseFloor = Number(process.env.NOISE_FLOOR_MS || 25);
const maxErrorRate = Number(process.env.MAX_ERROR_RATE || 0.01);

const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
let baseline = null;
if (fs.existsSync(baselinePath)) {
  baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
}

const rows = [];
let failed = false;

for (const [name, now] of Object.entries(current.p95_ms || {})) {
  const before = baseline?.p95_ms?.[name];
  let verdict = 'new';
  let delta = '';
  if (before !== undefined) {
    const diff = now - before;
    const pct = before > 0 ? diff / before : 0;
    delta = `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} ms (${(pct * 100).toFixed(0)}%)`;
    if (pct > tolerance && diff > noiseFloor) {
      verdict = 'REGRESSION';
      failed = true;
    } else {
      verdict = 'ok';
    }
  }
  rows.push(`| ${name} | ${before ?? '-'} | ${now} | ${delta} | ${verdict} |`);
}

if (current.error_rate !== null && current.error_rate > maxErrorRate) {
  failed = true;
}

const report = [
  `### Performance check (${baseline ? `baseline ${baseline.git_sha?.slice(0, 7)}` : 'no baseline yet'})`,
  '',
  '| endpoint | baseline p95 (ms) | current p95 (ms) | change | result |',
  '|---|---|---|---|---|',
  ...rows,
  '',
  `Error rate: ${(current.error_rate * 100).toFixed(2)}% (limit ${(maxErrorRate * 100).toFixed(2)}%). ` +
    `Throughput: ${current.rps} req/s. Tolerance: +${tolerance * 100}% and +${noiseFloor} ms.`,
  '',
  failed ? '**Result: regression detected**' : '**Result: pass**',
].join('\n');

console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}
process.exit(failed ? 1 : 0);
