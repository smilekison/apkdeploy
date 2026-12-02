import { NextResponse } from "next/server";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { getBuild } from "@/lib/store";
import { readFile } from "node:fs/promises";

export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isAuthorized(request)) return unauthorized();
  const { id } = await context.params;
  const build = await getBuild(id);
  if (!build) return NextResponse.json({ error: "Build not found" }, { status: 404 });
  const url = new URL(request.url);
  if (url.searchParams.get("logs") === "1") {
    const text = await readFile(build.logFile, "utf8").catch(() => "");
    return NextResponse.json({ logs: text });
  }
  return NextResponse.json({ build });
}
