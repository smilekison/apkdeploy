import "server-only";

const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
};

export const config = {
  dataDir: process.env.DATA_DIR || "/data",
  adminToken: process.env.APKDEPLOY_ADMIN_TOKEN || "",
  webhookSecret: process.env.GITHUB_WEBHOOK_SECRET || "",
  awsRegion: process.env.AWS_REGION || "us-east-1",
  s3Bucket: process.env.S3_BUCKET || "smk-apkdeploy",
  s3Prefix: (process.env.S3_PREFIX || "apkdeploy/").replace(/^\/+/, "").replace(/\/*$/, "/"),
  buildTimeoutMs: Number(process.env.BUILD_TIMEOUT_MS || 3_600_000),
  maxRetainedBuilds: Number(process.env.MAX_RETAINED_BUILDS || 100),
  allowedGithubOwners: (process.env.ALLOWED_GITHUB_OWNERS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean)
};

export function assertRuntimeConfig() {
  if (!config.adminToken || config.adminToken.length < 24) {
    throw new Error("APKDEPLOY_ADMIN_TOKEN must be set to at least 24 characters.");
  }
  if (!config.webhookSecret || config.webhookSecret.length < 24) {
    throw new Error("GITHUB_WEBHOOK_SECRET must be set to at least 24 characters.");
  }
  if (!Number.isFinite(config.buildTimeoutMs) || config.buildTimeoutMs < 60_000) {
    throw new Error("BUILD_TIMEOUT_MS must be at least 60000.");
  }
  if (!Number.isInteger(config.maxRetainedBuilds) || config.maxRetainedBuilds < 1) {
    throw new Error("MAX_RETAINED_BUILDS must be a positive integer.");
  }
  required("S3_BUCKET");
}
