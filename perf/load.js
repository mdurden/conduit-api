// k6 load profile for the Conduit API.
//
// Run:  k6 run -e BASE_URL=https://conduit-dev.example.com perf/load.js
//
// The profile mixes the read-heavy traffic of the home page with a small
// share of authenticated writes. handleSummary() writes a compact JSON file
// (perf/results/summary.json) that perf/compare.js diffs against the stored
// baseline to detect regressions.

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE_URL}/api`;
const RUN_ID = `${Date.now()}`;
// Bump PROFILE whenever the traffic mix or load shape changes: compare.js only
// compares runs with the same profile.
const PROFILE = 'v2';

// Every named endpoint gets a threshold so k6 reports it as its own
// sub-metric. The absolute limits are a coarse SLO; the regression gate is
// relative and lives in compare.js.
// "control" is GET /version: same network path, no database or cache work.
// compare.js subtracts its p95 so runner-to-AWS network distance, which
// changes from run to run, does not read as a regression.
const ENDPOINTS = ['control', 'list_articles', 'get_article', 'tags', 'login', 'create_article'];

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: Number(__ENV.VUS || 20) },
        { duration: __ENV.DURATION || '2m', target: Number(__ENV.VUS || 20) },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: Object.fromEntries([
    ['http_req_failed', ['rate<0.01']],
    ...ENDPOINTS.map((name) => [`http_req_duration{name:${name}}`, ['p(95)<1500']]),
  ]),
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

const json = { headers: { 'Content-Type': 'application/json' } };

export function setup() {
  const user = {
    username: `perf${RUN_ID}`,
    email: `perf${RUN_ID}@example.com`,
    password: `perf-${RUN_ID}`,
  };
  const reg = http.post(`${API}/users`, JSON.stringify({ user }), json);
  check(reg, { 'registered perf user': (r) => r.status === 201 || r.status === 200 });
  const token = reg.json('user.token');

  const auth = { headers: { ...json.headers, Authorization: `Token ${token}` } };
  const art = http.post(
    `${API}/articles`,
    JSON.stringify({
      article: {
        title: `Perf baseline ${RUN_ID}`,
        description: 'seed article for load test',
        body: 'Lorem ipsum '.repeat(50),
        tagList: ['perf'],
      },
    }),
    auth,
  );
  return { user, token, slug: art.json('article.slug') };
}

export default function (data) {
  const auth = { headers: { ...json.headers, Authorization: `Token ${data.token}` } };

  const control = http.get(`${BASE_URL}/version`, { tags: { name: 'control' } });
  check(control, { 'version 200': (r) => r.status === 200 });

  const list = http.get(`${API}/articles?limit=10&offset=0`, { tags: { name: 'list_articles' } });
  check(list, { 'list 200': (r) => r.status === 200 });

  const tags = http.get(`${API}/tags`, { tags: { name: 'tags' } });
  check(tags, { 'tags 200': (r) => r.status === 200 });

  if (data.slug) {
    const one = http.get(`${API}/articles/${data.slug}`, { tags: { name: 'get_article' } });
    check(one, { 'article 200': (r) => r.status === 200 });
  }

  // ~25% of iterations log in, so the login p95 (bcrypt, CPU-bound) rests on
  // enough samples to be stable; ~10% also write, roughly matching a
  // read-heavy site.
  const roll = Math.random();
  if (roll < 0.25) {
    const login = http.post(
      `${API}/users/login`,
      JSON.stringify({ user: { email: data.user.email, password: data.user.password } }),
      { ...json, tags: { name: 'login' } },
    );
    check(login, { 'login 200': (r) => r.status === 200 });
  }

  if (roll < 0.1) {
    const created = http.post(
      `${API}/articles`,
      JSON.stringify({
        article: {
          title: `perf ${RUN_ID} ${__VU}-${__ITER}`,
          description: 'load test',
          body: 'body',
          tagList: ['perf'],
        },
      }),
      { ...auth, tags: { name: 'create_article' } },
    );
    check(created, { 'create 201': (r) => r.status === 201 || r.status === 200 });
  }

  sleep(1);
}

// Delete everything this run created, so dev does not fill up with test
// posts. Runs once after the load, outside the measured window; its requests
// are tagged "cleanup" and have no threshold.
export function teardown(data) {
  const auth = { headers: { ...json.headers, Authorization: `Token ${data.token}` }, tags: { name: 'cleanup' } };
  const author = encodeURIComponent(data.user.username);
  // Deleting shifts the list, so always read the first page until it is empty.
  for (let page = 0; page < 200; page++) {
    const res = http.get(`${API}/articles?author=${author}&limit=100&offset=0`, auth);
    const slugs = res.status === 200 ? res.json('articles').map((a) => a.slug) : [];
    if (slugs.length === 0) break;
    for (const slug of slugs) {
      http.del(`${API}/articles/${slug}`, null, auth);
    }
  }
}

export function handleSummary(data) {
  const p95 = {};
  for (const name of ENDPOINTS) {
    const metric = data.metrics[`http_req_duration{name:${name}}`];
    if (metric && metric.values && metric.values['p(95)'] !== undefined) {
      p95[name] = Math.round(metric.values['p(95)'] * 10) / 10;
    }
  }
  const compact = {
    generated_at: new Date().toISOString(),
    base_url: BASE_URL,
    git_sha: __ENV.GIT_SHA || 'unknown',
    profile: PROFILE,
    p95_ms: p95,
    error_rate: data.metrics.http_req_failed ? data.metrics.http_req_failed.values.rate : null,
    rps: data.metrics.http_reqs ? Math.round(data.metrics.http_reqs.values.rate * 10) / 10 : null,
  };
  return {
    'perf/results/summary.json': JSON.stringify(compact, null, 2),
    stdout: `${JSON.stringify(compact, null, 2)}\n`,
  };
}
