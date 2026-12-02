import { NextResponse } from "next/server";
import { verifyWebhook, parseGithubUrl } from "@/lib/github";
import { startBuild } from "@/lib/runner";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyWebhook(raw, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }
  try {
    const event = request.headers.get("x-github-event");
    if (event !== "push") return NextResponse.json({ accepted: true, ignored: true });
    const payload = JSON.parse(raw) as { repository?: { clone_url?: string }; ref?: string; after?: string; deleted?: boolean };
    if (payload.deleted || !payload.repository?.clone_url || !payload.ref?.startsWith("refs/heads/")) {
      return NextResponse.json({ accepted: true, ignored: true });
    }
    const parsed = parseGithubUrl(payload.repository.clone_url);
    const build = await startBuild({
      repoUrl: `https://github.com/${parsed.owner}/${parsed.repository}`,
      branch: payload.ref.slice("refs/heads/".length),
      projectDir: process.env.DEFAULT_PROJECT_DIR || "apps/mobile",
      buildTypes: ["debug"],
      triggeredBy: "webhook",
      commitSha: payload.after
    });
    return NextResponse.json({ accepted: true, buildId: build.id }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Webhook processing failed" }, { status: 400 });
  }
}
