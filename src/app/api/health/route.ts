import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json({ service: "apkdeploy", status: "ok", timestamp: new Date().toISOString() });
}
