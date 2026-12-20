> [!NOTE]
> **This fork is one of three repositories in a DevOps take-home solution.**
> Start at [`realworld-platform`](https://github.com/mdurden/realworld-platform):
> its README covers the architecture, setup, design decisions and known gaps.
>
> | Repository | Role |
> |---|---|
> | [`realworld-platform`](https://github.com/mdurden/realworld-platform) | Terraform, Argo CD GitOps config, Helm chart, platform pipelines, docs |
> | **`conduit-api`** (this repo) | Node/Express/Prisma API |
> | [`conduit-web`](https://github.com/mdurden/conduit-web) | React frontend |
>
> Added in this fork, on top of upstream:
> - `src/app/observability.ts`: `/healthz`, `/readyz` (checks the database),
>   `/version`, Prometheus `/metrics` and a JSON access log per request
> - `src/app/cache.ts`: Valkey/Redis cache for the tag list that falls back to
>   the database if the cache is unavailable, cleared on every article write
> - `src/app/visibility.ts`: upstream showed anonymous visitors only content
>   by seeded "demo" users; that is now opt-in (`CONTENT_VISIBILITY=demo-only`)
> - Graceful shutdown on SIGTERM, and a required `JWT_SECRET` in production (`src/main.ts`)
> - `Dockerfile` (multi-stage, non-root) and `docker-compose.yml` for local runs
> - `perf/`: k6 load test and a comparison against the last good baseline
> - `tests/smoke/api.hurl`: end-to-end smoke suite, the blocking gate in CI
>   and after every dev deploy
> - `.github/workflows/ci.yml`: lint, unit tests, smoke suite, RealWorld API
>   spec (report only), image scan and push, deploy to dev, and the
>   performance gate
>
> Why three repositories: [ADR 0007](https://github.com/mdurden/realworld-platform/blob/main/docs/adr/0007-repository-layout.md).

# ![Node/Express/Prisma Example App](project-logo.png)

[![Build Status](https://travis-ci.org/anishkny/node-express-realworld-example-app.svg?branch=master)](https://travis-ci.org/anishkny/node-express-realworld-example-app)

> ### Example Node (Express + Prisma) codebase containing real world examples (CRUD, auth, advanced patterns, etc) that adheres to the [RealWorld](https://github.com/gothinkster/realworld-example-apps) API spec.

<a href="https://thinkster.io/tutorials/node-json-api" target="_blank"><img width="454" src="https://raw.githubusercontent.com/gothinkster/realworld/master/media/learn-btn-hr.png" /></a>

## Getting Started

### Prerequisites

Run the following command to install dependencies:

```shell
npm install
```

### Environment variables

This project depends on some environment variables.
If you are running this project locally, create a `.env` file at the root for these variables.
Your host provider should included a feature to set them there directly to avoid exposing them.

Here are the required ones:

```
DATABASE_URL=
JWT_SECRET=
NODE_ENV=production
```

### Generate your Prisma client

Run the following command to generate the Prisma Client which will include types based on your database schema:

```shell
npx prisma generate
```

### Apply any SQL migration script

Run the following command to create/update your database based on existing sql migration scripts:

```shell
npx prisma migrate deploy
```

### Run the project

Run the following command to run the project:

```shell
npx nx serve api
```

### Seed the database

The project includes a seed script to populate the database:

```shell
npx prisma db seed
```

## Deploy on a remote server

Run the following command to:
- install dependencies
- apply any new migration sql scripts
- run the server

```shell
npm ci && npx prisma migrate deploy && node dist/api/main.js
```
