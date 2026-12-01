# Deployment Guide

Production is `https://robots.mohsinbhat.in`, running on the k3s cluster managed by the
`azyntor-k8s` GitOps repository (chart `charts/robots-project`, ArgoCD application
`robots-project-prod`, namespace `robots-project`). SSH access rules live in the infra
folder's `AGENTS_SSH_AND_DEPLOY.md`; read them first.

The older Docker Compose on two servers setup and the Jenkins pipeline (`Jenkinsfile`) are
retired.

## What runs

| Piece | Notes |
|---|---|
| App | One pod built from `Dockerfile`: Next.js and Socket.IO in `server-dist/server.js`, port 3002, non-root |
| PostgreSQL | CloudNativePG cluster `robots-project-postgres` with pgvector, daily backup to S3 |
| Redis | `robots-project-redis`: rate limits and the write-behind queue for reactions and comments |
| Uploads | Volume `robots-project-uploads` mounted at `/app/public/uploads`, served by `lib/serve-uploads.ts` |

Production deploys from the **`Mohsin_production`** branch. Merge `main` into it.

## Differences from `main` to keep when merging

- `lib/prisma.ts` picks the driver from `DATABASE_URL`: Neon hosts use the Neon driver,
  everything else uses `pg`. Neon's driver cannot connect to the production database.
- `Dockerfile` compiles the server and carries the Prisma CLI for migrations.
- `server.ts` serves `/uploads/`. Files under `/uploads/verification/` are admin-only.

## Release steps

1. **Check for schema changes.** `main` applies them with `prisma db push`, so a merge can
   change `prisma/schema.prisma` without adding a migration. Against a copy of the
   production schema:

   ```bash
   npx prisma migrate deploy
   npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```

   If there is a difference, add it as a new migration and review it for data loss.
2. **Push** `Mohsin_production`.
3. **Build** on the node with Argo Workflows (`<sha>` is the short commit id):

   ```bash
   argo submit -n argo --from workflowtemplate/backend-kaniko-build \
     -p repo=ArinovaStudio/Robots-project -p git-ref=Mohsin_production -p git-sha=<sha> \
     -p context-sub-path= -p dockerfile=Dockerfile \
     -p destination-image=robots-project -p cred-mode=none --wait
   ```

4. **Back up** the database (a CNPG `Backup` with `method: plugin`) and wait for `completed`.
5. **Migrate**, before the new version starts: run a one-off Job from the new image with
   `npx prisma migrate deploy`, taking its environment from
   `robots-project-runtime-secrets`.
6. **Bump the tag** with the `gitops-tag-bump` workflow
   (`chart-path=charts/robots-project/values-prod.yaml`, `image-keys=backend.tag`).
7. **Sync** `robots-project-prod` in ArgoCD (it does not sync on its own), then check the
   pod, its logs and the site.

To roll back the app, set `backend.tag` to the previous value and sync. Migrations are not
reversed, so keep them additive.

## Build-time settings

`NEXT_PUBLIC_*` values are compiled into the image. `NEXT_PUBLIC_APP_URL` defaults to the
production URL in the `Dockerfile`.

## Runtime settings

Secrets come from the Infisical project for this app. `REDIS_URL` is composed in the chart
from the Redis password secret. Optional features stay off until their keys are set:

| Keys | Without them |
|---|---|
| `EMAIL_USER`, `EMAIL_PASS` | Signup and password reset cannot send their codes |
| `GOOGLE_*`, `FACEBOOK_*` | Social login unavailable |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Payments unavailable |
| `CLOUDINARY_*` | Uploads stay on the local volume |
| `OLLAMA_HOST` | Matching falls back to keywords |

## Local development

```bash
npm install --legacy-peer-deps
docker compose up -d postgres redis
npx prisma migrate deploy
npm run dev
```
