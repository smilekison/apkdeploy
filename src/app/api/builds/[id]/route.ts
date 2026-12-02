import { NextResponse } from "next/server";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { getBuild } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isAuthorized(request)) return unauthorized();
  const { id } = await context.params;
  const build = await getBuild(id);
  if (!build) return NextResponse.json({ error: "Build not found" }, { status: 404 });
  return NextResponse.json({ build });
}
