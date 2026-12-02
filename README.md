# APKDeploy

Self-hosted Android APK build service. APKDeploy accepts a Git repository and branch, runs Android builds inside the same application container, records build history on a persistent filesystem, and uploads APKs to S3.

## MVP architecture

- One Docker container: Next.js UI/API + build runner + Android SDK + Java.
- No builder containers, Docker socket, Redis, external database, or build queue service.
- One build at a time; durable JSON metadata and logs under `/data`.
- Artifacts are uploaded to the configured S3 bucket under `apkdeploy/`.
- GitHub webhooks can trigger builds; manual builds are available from the dashboard.
- Builds run as a non-root process. Repository URLs are validated and shell commands are invoked without a shell.

## Development

Requirements: Docker with BuildKit.

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:3000. On first run, configure the admin token and AWS credentials in the environment.

## Configuration

See [Environment variables](#environment-variables). Never commit real credentials.

| Variable | Purpose |
|---|---|
| `APKDEPLOY_ADMIN_TOKEN` | Bearer token for the admin API and dashboard session bootstrap |
| `GITHUB_WEBHOOK_SECRET` | HMAC secret for GitHub webhook verification |
| `AWS_REGION` | AWS region (initial deployment: `us-east-1`) |
| `S3_BUCKET` | Existing AutoDeploy bucket (initial deployment: `smk-apkdeploy`) |
| `S3_PREFIX` | Artifact prefix, defaults to `apkdeploy/` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Prefer an EC2 instance role in production; use credentials only where necessary |
| `BUILD_TIMEOUT_MS` | Maximum build duration |
| `MAX_RETAINED_BUILDS` | Metadata/log retention count |

Grant the APKDeploy identity access only to the `apkdeploy/*` object prefix, plus bucket listing constrained by that prefix where possible. Do not reuse AutoDeploy's unrestricted application credentials. The service does not alter AutoDeploy's database or Builds dashboard.

## Supported first target: Expo / React Native

For the DeepSleep monorepo, use the repository root, branch `main`, project directory `apps/mobile`, and build type `debug` or `release`. The build runner installs workspace dependencies, runs Expo prebuild, and invokes the generated Gradle wrapper. Android project settings remain owned by the target repository.

## Security notes

APKDeploy executes package scripts and Gradle code from the selected repository. Use only repositories you trust. Deploy behind HTTPS, set a strong admin token and webhook secret, use a dedicated EC2 instance role scoped to the APKDeploy S3 prefix, and apply Docker CPU/memory/disk limits at deployment. Do not expose the container's management port publicly without a reverse proxy and access control.

## Current status

This repository is the first MVP foundation. Validate builds on the target EC2 instance before treating it as production-ready; Android builds are resource-intensive and custom native modules still require physical-device testing.
