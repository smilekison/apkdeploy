import "server-only";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { config } from "./config";

const client = new S3Client({ region: config.awsRegion });

export async function uploadArtifact(localPath: string, buildId: string): Promise<{ fileName: string; s3Key: string; size: number; sha256: string }> {
  const fileName = path.basename(localPath);
  const info = await stat(localPath);
  const hash = createHash("sha256");
  const stream = createReadStream(localPath);
  for await (const chunk of stream) hash.update(chunk);
  const sha256 = hash.digest("hex");
  const s3Key = `${config.s3Prefix}${buildId}/${fileName}`;
  await client.send(new PutObjectCommand({
    Bucket: config.s3Bucket,
    Key: s3Key,
    Body: createReadStream(localPath),
    ContentLength: info.size,
    ContentType: "application/vnd.android.package-archive",
    Metadata: { sha256, "build-id": buildId }
  }));
  return { fileName, s3Key, size: info.size, sha256 };
}
