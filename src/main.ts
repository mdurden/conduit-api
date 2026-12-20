import express from 'express';
import cors from 'cors';
import * as bodyParser from 'body-parser';
import routes from './app/routes/routes';
import HttpException from './app/models/http-exception.model';
import { opsRouter, requestInstrumentation } from './app/observability';
import { closeCache } from './app/cache';
import prisma from './prisma/prisma-client';

// The upstream code falls back to a hard-coded JWT secret. That is fine for a
// laptop, but in a deployed environment it would let anyone mint tokens, so
// refuse to start without a real secret.
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  process.stderr.write('JWT_SECRET must be set when NODE_ENV=production\n');
  process.exit(1);
}

const app = express();

/**
 * App Configuration
 */

// Requests arrive through the AWS ALB; trust its X-Forwarded-* headers.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(opsRouter);
app.use(requestInstrumentation);
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(routes);

// Serves images
app.use(express.static(__dirname + '/assets'));

app.get('/', (req: express.Request, res: express.Response) => {
  res.json({ status: 'API is running on /api' });
});

/* eslint-disable */
app.use(
  (
    err: Error | HttpException,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    // @ts-ignore
    if (err && err.name === 'UnauthorizedError') {
      return res.status(401).json({
        status: 'error',
        message: 'missing authorization credentials',
      });
      // @ts-ignore
    } else if (err && err.errorCode) {
      // @ts-ignore
      res.status(err.errorCode).json(err.message);
    } else if (err) {
      res.status(500).json(err.message);
    }
  },
);
/* eslint-enable */

/**
 * Server activation
 */

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.info(`server up on port ${PORT}`);
});

// Kubernetes sends SIGTERM on rollout and scale-in. Stop accepting new
// connections, let in-flight requests finish, then release the database and
// cache connections. The pod's preStop hook and terminationGracePeriodSeconds
// give the ALB time to deregister the target first.
const shutdown = (signal: string) => {
  console.info(`${signal} received, shutting down`);
  server.close(async () => {
    await Promise.allSettled([prisma.$disconnect(), closeCache()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 25_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
