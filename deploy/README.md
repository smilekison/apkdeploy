# Staging deployment notes

APKDeploy is deployed independently of AutoDeploy. Do not edit AutoDeploy's application deployment or artifact-build configuration for this service.

## Build and run

1. Create a dedicated EC2 instance role policy or credentials scoped to `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`.
2. Add required environment values to the APKDeploy host's private `.env` file. Generate secrets locally with a cryptographically secure random generator. Never commit them.
3. Build the image and run it using Docker Compose:

```bash
docker compose build
docker compose up -d
docker compose logs -f apkdeploy
```

4. Put a TLS reverse proxy in front of port 3000 and restrict access to the dashboard.
5. Check `GET /api/health`.
6. Open the dashboard, enter `APKDEPLOY_ADMIN_TOKEN`, then run the first DeepSleep debug build.

## S3 identity

Bucket: `smk-apkdeploy`  
Region: `us-east-1`  
Prefix: `apkdeploy/*`

Suggested object permissions for the APKDeploy role/user:
- `s3:PutObject` on `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`
- `s3:GetObject` on `arn:aws:s3:::smk-apkdeploy/apkdeploy/*`

Avoid granting `s3:DeleteObject` unless retention deletion is implemented. `ListBucket` is not needed for current upload/download paths. Use the EC2 instance profile role where possible; the AWS SDK automatically discovers it.

## GitHub webhook

Configure a repository webhook:
- Payload URL: `https://<your-apkdeploy-host>/api/webhooks/github`
- Content type: `application/json`
- Secret: same value as `GITHUB_WEBHOOK_SECRET`
- Event: Push events

Webhook push builds currently use the generic project root and debug APK. Use the dashboard for monorepos or custom project directories.

## Persistence

The named Docker volume `apkdeploy-data` stores workspaces, build history, logs, npm cache and Gradle cache. Back it up before replacing the host or removing the volume. Rebuilding or recreating the container must not remove this volume.
