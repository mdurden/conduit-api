#!/usr/bin/env node
// Add a passing run to the baseline window and keep the last WINDOW runs
// (default 5) with the same load profile.
//
// Usage: node perf/promote.js <baselines.json> <current.json> <out.json>
//
// <baselines.json> may be missing (first run). Only passing runs are
// promoted, so a regression never becomes part of its own baseline. To accept
// a deliberate slowdown, delete baselines.json in the bucket; the next run
// starts a new window.

const fs = require('fs');

const [baselinesPath, currentPath, outPath] = process.argv.slice(2);
if (!baselinesPath || !currentPath || !outPath) {
  console.error('usage: promote.js <baselines.json> <current.json> <out.json>');
  process.exit(2);
}
const windowSize = Number(process.env.WINDOW || 5);

const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
let runs = [];
if (fs.existsSync(baselinesPath)) {
  const stored = JSON.parse(fs.readFileSync(baselinesPath, 'utf8'));
  runs = Array.isArray(stored.runs) ? stored.runs : [];
}
runs = [...runs.filter((r) => r.profile === current.profile), current].slice(-windowSize);
fs.writeFileSync(outPath, `${JSON.stringify({ runs }, null, 2)}\n`);
console.log(`baseline window: ${runs.length} run(s), profile ${current.profile}`);
