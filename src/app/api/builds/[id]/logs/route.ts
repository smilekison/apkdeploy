import { NextResponse } from "next/server";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { getBuild, stderrPath } from "@/lib/store";
import { readFile } from "node:fs/promises";

export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isAuthorized(request)) return unauthorized();
  const { id } = await context.params;
  const build = await getBuild(id);
  if (!build) return NextResponse.json({ error: "Build not found" }, { status: 404 });
  const stream = new URL(request.url).searchParams.get("stream");
  const target = stream === "stderr" ? (build.stderrFile || stderrPath(id)) : build.logFile;
  const logs = await readFile(target, "utf8").catch(() => "");
  return new Response(logs, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
