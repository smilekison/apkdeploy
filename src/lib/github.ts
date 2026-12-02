import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config";

export interface ParsedRepo {
  url: string;
  owner: string;
  repository: string;
}

export function parseGithubUrl(input: string): ParsedRepo {
  let parsed: URL;
  try { parsed = new URL(input); } catch { throw new Error("Enter a valid GitHub repository URL."); }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com" || parsed.username || parsed.password) {
    throw new Error("Only HTTPS github.com repository URLs are supported.");
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) throw new Error("Repository URL must look like https://github.com/owner/repository.");
  const [owner, rawRepo] = parts;
  const repository = rawRepo.replace(/\.git$/i, "");
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository)) {
    throw new Error("Invalid GitHub owner or repository name.");
  }
  if (config.allowedGithubOwners.length && !config.allowedGithubOwners.includes(owner.toLowerCase())) {
    throw new Error("This GitHub owner is not allowed by ALLOWED_GITHUB_OWNERS.");
  }
  return { url: `https://github.com/${owner}/${repository}.git`, owner, repository };
}

export function safeRelativePath(input: string): string {
  const value = input.trim() || ".";
  if (value.startsWith("/") || value.includes("\\") || value.split("/").some(part => part === "..")) {
    throw new Error("Project directory must be a safe relative path inside the repository.");
  }
  return value;
}

export function verifyWebhook(rawBody: string, signature: string | null): boolean {
  if (!config.webhookSecret || !signature?.startsWith("sha256=")) return false;
  const expected = `sha256=${createHmac("sha256", config.webhookSecret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
