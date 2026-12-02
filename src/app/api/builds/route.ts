import { NextResponse } from "next/server";
import { z } from "zod";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { listBuilds } from "@/lib/store";
import { startBuild } from "@/lib/runner";

export const dynamic = "force-dynamic";
const requestSchema = z.object({
  repoUrl: z.string().url(),
  branch: z.string().min(1).max(200),
  projectDir: z.string().max(300).default("."),
  buildTypes: z.array(z.enum(["debug", "release"])).min(1).max(2)
});

export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();
  return NextResponse.json({ builds: await listBuilds() });
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) return unauthorized();
  try {
    const input = requestSchema.parse(await request.json());
    const build = await startBuild({ ...input, triggeredBy: "manual" });
    return NextResponse.json({ build }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid build request";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
