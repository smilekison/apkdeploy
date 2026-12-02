# Staging deployment notes

APKDeploy is deployed independently of AutoDeploy. Do not edit AutoDeploy's application deployment or artifact-build configuration for this service.

## Build and run

1. Attach a dedicated EC2 instance role policy scoped to `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`. The example policy is in `deploy/apkdeploy-s3-policy.json`.
2. Create a private `.env` file using `.env.example`. Generate strong random values for `APKDEPLOY_ADMIN_TOKEN` and `GITHUB_WEBHOOK_SECRET`. Never commit them.
3. Leave `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` blank when using an EC2 instance profile.
4. Build and run:

```bash
docker compose build
docker compose up -d
docker compose logs -f apkdeploy
```

5. Put a TLS reverse proxy in front of port 3000 and restrict dashboard access.
6. Check `GET /api/health`, open the dashboard, enter the admin token, and run a DeepSleep debug build.

## S3 identity

Bucket: `smk-apkdeploy`  
Region: `us-east-1`  
Prefix: `apkdeploy/*`

The application requires only:
- `s3:PutObject` on `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`
- `s3:GetObject` on `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`

It does not require bucket-wide list or delete permission for the current MVP. Do not reuse AutoDeploy's application role if that role is broader than this prefix. The S3 access is performed by the application process, not by build subprocesses. Repository-controlled build scripts do not receive static AWS credential environment variables, but builds still execute untrusted third-party code. Run only repositories you trust; use a dedicated instance and apply network/metadata controls appropriate to your environment.

## GitHub webhook

Configure a repository webhook:
- Payload URL: `https://<your-apkdeploy-host>/api/webhooks/github`
- Content type: `application/json`
- Secret: same value as `GITHUB_WEBHOOK_SECRET`
- Event: Push events

Webhook builds use `DEFAULT_PROJECT_DIR` (defaults to `apps/mobile`) and build the exact pushed commit as a debug APK. The dashboard supports choosing a project directory and debug/release build types manually.

## Persistence and replacement

The named Docker volume `apkdeploy-data` stores build metadata, workspaces, logs, npm cache and Gradle cache. Back it up before replacing the host or removing the volume. Rebuilding/recreating the container must not remove this volume.

## First target

- Repo: `https://github.com/smilekison/DeepSleep`
- Branch: `main`
- Project directory: `apps/mobile`
- Initial build: `debug`
- Release APK: ensure the repository contains correct signing configuration before distributing a production release.
