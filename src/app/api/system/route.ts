import { NextResponse } from "next/server";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { config } from "@/lib/config";
import { isBuildRunning } from "@/lib/runner";
import { statfs } from "node:fs/promises";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();
  let disk: { totalBytes: number; freeBytes: number } | null = null;
  try {
    const fs = await statfs(config.dataDir);
    disk = { totalBytes: Number(fs.blocks * fs.bsize), freeBytes: Number(fs.bavail * fs.bsize) };
  } catch { /* storage stats are best-effort */ }
  return NextResponse.json({
    service: "apkdeploy",
    buildActive: isBuildRunning(),
    awsRegion: config.awsRegion,
    bucket: config.s3Bucket,
    prefix: config.s3Prefix,
    disk
  });
}
