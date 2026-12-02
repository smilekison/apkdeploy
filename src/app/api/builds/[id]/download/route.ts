import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { S3Client } from "@aws-sdk/client-s3";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { getBuild } from "@/lib/store";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";
const s3 = new S3Client({ region: config.awsRegion });
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isAuthorized(request)) return unauthorized();
  const { id } = await context.params;
  const build = await getBuild(id);
  if (!build || build.status !== "success") return NextResponse.json({ error: "Build artifact not found" }, { status: 404 });
  const key = new URL(request.url).searchParams.get("key");
  const artifact = build.artifacts.find(item => item.s3Key === key);
  if (!artifact || !artifact.s3Key.startsWith(config.s3Prefix)) return NextResponse.json({ error: "Artifact not found" }, { status: 404 });
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: config.s3Bucket, Key: artifact.s3Key }), { expiresIn: 300 });
  return NextResponse.json({ url, expiresIn: 300 });
}
