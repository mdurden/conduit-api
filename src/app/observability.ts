import { NextFunction, Request, Response, Router } from 'express';
import * as client from 'prom-client';
import prisma from '../prisma/prisma-client';

/**
 * Operational endpoints and instrumentation for running on Kubernetes.
 *
 * - /healthz : liveness. Never touches dependencies, so a slow database
 *              does not cause the kubelet to restart healthy pods.
 * - /readyz  : readiness. Checks the database so the ALB stops routing to
 *              pods that cannot serve traffic.
 * - /version : the git SHA baked into the image. CI polls it to know when
 *              a rollout has reached the environment.
 * - /metrics : Prometheus exposition format (scraped via ServiceMonitor).
 */

export const register = new client.Registry();
// 'app' rather than 'service': the Prometheus Operator already attaches a
// 'service' target label, which would rename ours to exported_service.
register.setDefaultLabels({ app: 'conduit-api' });
client.collectDefaultMetrics({ register });

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency by route, method and status code',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register],
});

const httpInFlight = new client.Gauge({
  name: 'http_requests_in_flight',
  help: 'HTTP requests currently being served',
  registers: [register],
});

const OPS_PATHS = new Set(['/healthz', '/readyz', '/metrics', '/version']);

/**
 * Express exposes the matched route pattern (e.g. /articles/:slug) only
 * after routing, and resets req.baseUrl once the router exits, so the mount
 * prefix is re-derived from the original URL. Using the pattern instead of
 * the raw URL keeps label cardinality bounded.
 */
const routeLabel = (req: Request): string => {
  if (req.route?.path) {
    const prefix = req.originalUrl.startsWith('/api/') ? '/api' : '';
    return `${prefix}${req.route.path}`;
  }
  return 'unmatched';
};

export const requestInstrumentation = (req: Request, res: Response, next: NextFunction) => {
  if (OPS_PATHS.has(req.path)) {
    return next();
  }
  const start = process.hrtime.bigint();
  httpInFlight.inc();
  res.on('finish', () => {
    httpInFlight.dec();
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = routeLabel(req);
    httpDuration.observe(
      { method: req.method, route, status_code: String(res.statusCode) },
      seconds,
    );
    // One JSON line per request: Fluent Bit ships stdout to CloudWatch Logs,
    // where Logs Insights can filter and aggregate on these fields.
    process.stdout.write(
      `${JSON.stringify({
        ts: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : 'info',
        msg: 'request',
        method: req.method,
        route,
        path: req.path,
        status: res.statusCode,
        duration_ms: Math.round(seconds * 1000),
        trace_id: req.header('x-amzn-trace-id') ?? undefined,
      })}\n`,
    );
  });
  return next();
};

export const opsRouter = Router();

opsRouter.get('/healthz', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

opsRouter.get('/readyz', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ready' });
  } catch (error) {
    res.status(503).json({ status: 'not ready', reason: 'database unreachable' });
  }
});

opsRouter.get('/version', (_req: Request, res: Response) => {
  res.json({ version: process.env.GIT_SHA ?? 'unknown' });
});

opsRouter.get('/metrics', async (_req: Request, res: Response) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});
