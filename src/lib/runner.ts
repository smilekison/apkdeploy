import "server-only";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { logPath, saveBuild } from "./store";
import { parseGithubUrl, safeRelativePath } from "./github";
import { uploadArtifact } from "./s3";
import type { BuildRecord, BuildRequest, BuildType } from "./types";

let activeBuildId: string | null = null;

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, log: NodeJS.WritableStream, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    const write = (chunk: Buffer) => log.write(chunk);
    child.stdout.on("data", write);
    child.stderr.on("data", write);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
      reject(new Error(`Command timed out after ${timeoutMs}ms: ${command}`));
    }, timeoutMs);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Command failed with exit code ${code}: ${command} ${args.join(" ")}`));
    });
  });
}

async function existing(pathname: string): Promise<boolean> {
  try { return (await stat(pathname)).isFile(); } catch { return false; }
}

export function isBuildRunning() { return activeBuildId !== null; }

export async function startBuild(input: BuildRequest): Promise<BuildRecord> {
  if (activeBuildId) throw new Error("A build is already running. Please try again after it finishes.");
  const repo = parseGithubUrl(input.repoUrl);
  const branch = input.branch.trim();
  if (!branch || branch.length > 200 || branch.startsWith("-") || /[\s\0]/.test(branch)) throw new Error("Enter a valid branch name.");
  const projectDir = safeRelativePath(input.projectDir);
  const buildTypes = [...new Set(input.buildTypes)] as BuildType[];
  if (!buildTypes.length || buildTypes.some(type => !["debug", "release"].includes(type))) throw new Error("Select debug, release, or both.");
  const id = randomUUID();
  const workspace = path.join(config.dataDir, "workspaces", id);
  const logFile = logPath(id);
  const record: BuildRecord = {
    id, repoUrl: repo.url, owner: repo.owner, repository: repo.repository, branch, projectDir,
    buildTypes, status: "queued", triggeredBy: input.triggeredBy,
    commitSha: input.commitSha, createdAt: new Date().toISOString(), artifacts: [], logFile
  };
  activeBuildId = id;
  await saveBuild(record);
  void execute(record, workspace).finally(() => { activeBuildId = null; });
  return record;
}

async function execute(record: BuildRecord, workspace: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const log = createWriteStream(record.logFile, { flags: "a", mode: 0o600 });
  const env = {
    ...process.env,
    CI: "1",
    GRADLE_USER_HOME: path.join(config.dataDir, "cache", "gradle"),
    npm_config_cache: path.join(config.dataDir, "cache", "npm"),
    ANDROID_HOME: process.env.ANDROID_HOME || "/opt/android-sdk",
    ANDROID_SDK_ROOT: process.env.ANDROID_SDK_ROOT || "/opt/android-sdk"
  };
  const timeout = config.buildTimeoutMs;
  try {
    record.status = "running";
    record.startedAt = startedAt;
    await saveBuild(record);
    await mkdir(path.dirname(workspace), { recursive: true });
    await mkdir(workspace, { recursive: true });
    log.write(`APKDeploy build ${record.id}\nRepository: ${record.repoUrl}\nBranch: ${record.branch}\nProject: ${record.projectDir}\n\n`);
    await run("git", ["clone", "--depth", "1", "--branch", record.branch, record.repoUrl, workspace], path.dirname(workspace), env, log, Math.min(timeout, 180_000));
    const projectRoot = path.resolve(workspace, record.projectDir);
    if (!projectRoot.startsWith(path.resolve(workspace) + path.sep) && projectRoot !== path.resolve(workspace)) throw new Error("Project path escapes workspace.");
    const packageJson = path.join(workspace, "package.json");
    const mobilePackage = path.join(projectRoot, "package.json");
    if (await existing(packageJson)) {
      await run("npm", ["install", "--no-audit", "--no-fund"], workspace, env, log, timeout);
    } else if (await existing(mobilePackage)) {
      await run("npm", ["install", "--no-audit", "--no-fund"], projectRoot, env, log, timeout);
    }
    await run("npx", ["expo", "prebuild", "--platform", "android", "--no-install", "--non-interactive"], projectRoot, env, log, timeout);
    const androidDir = path.join(projectRoot, "android");
    const gradle = path.join(androidDir, "gradlew");
    if (!(await existing(gradle))) throw new Error("Expo prebuild did not create android/gradlew.");
    await run("chmod", ["u+x", gradle], androidDir, env, log, 30_000);
    const tasks = record.buildTypes.map(type => type === "debug" ? "assembleDebug" : "assembleRelease");
    await run("./gradlew", ["--no-daemon", "--stacktrace", ...tasks], androidDir, env, log, timeout);
    for (const type of record.buildTypes) {
      const apk = path.join(androidDir, "app", "build", "outputs", "apk", type, `app-${type}.apk`);
      if (!(await existing(apk))) throw new Error(`Expected APK was not created: ${apk}`);
      record.artifacts.push(await uploadArtifact(apk, id));
    }
    record.status = "success";
    log.write("\nBuild completed successfully. APKs uploaded to S3.\n");
  } catch (error) {
    record.status = "failed";
    record.error = error instanceof Error ? error.message : "Unknown build failure";
    log.write(`\nBUILD FAILED: ${record.error}\n`);
  } finally {
    record.finishedAt = new Date().toISOString();
    record.durationMs = Date.now() - startedMs;
    await saveBuild(record);
    log.end();
    // Keep the worktree only long enough to upload and preserve logs; dependencies live in caches.
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}
