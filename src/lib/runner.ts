import "server-only";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { logPath, stderrPath, saveBuild } from "./store";
import { parseGithubUrl, safeRelativePath } from "./github";
import { uploadArtifact } from "./s3";
import type { BuildRecord, BuildRequest, BuildType } from "./types";

let activeBuildId: string | null = null;

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, log: NodeJS.WritableStream, stderrLog: NodeJS.WritableStream, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", chunk => log.write(chunk));
    child.stderr.on("data", chunk => { log.write(`[STDERR] ${chunk.toString()}`); stderrLog.write(chunk); });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      log.write(`\nCommand timeout reached; terminating ${command}.\n`);
      child.kill("SIGTERM");
      const forceTimer = setTimeout(() => child.kill("SIGKILL"), 10_000);
      forceTimer.unref();
    }, timeoutMs);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`Command timed out after ${timeoutMs}ms: ${command}`));
      else if (code === 0) resolve();
      else reject(new Error(`Command failed with exit code ${code}: ${command} ${args.join(" ")}`));
    });
  });
}

function runCapture(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`Command timed out: ${command}`));
      else if (code === 0) resolve(stdout.trim());
      else reject(new Error(`Command failed (${code}): ${command} ${stderr.slice(-2000)}`));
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

  // Acquire the in-process build lock before any await to prevent concurrent POST races.
  const id = randomUUID();
  activeBuildId = id;
  try {
    const workspace = path.join(config.dataDir, "workspaces", id);
    const record: BuildRecord = {
      id, repoUrl: repo.url, owner: repo.owner, repository: repo.repository, branch, projectDir,
      buildTypes, status: "queued", triggeredBy: input.triggeredBy,
      commitSha: input.commitSha, createdAt: new Date().toISOString(), artifacts: [], logFile: logPath(id)
    };
    await saveBuild(record);
    void execute(record, workspace).finally(() => { if (activeBuildId === id) activeBuildId = null; });
    return record;
  } catch (error) {
    if (activeBuildId === id) activeBuildId = null;
    throw error;
  }
}

async function execute(record: BuildRecord, workspace: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const log = createWriteStream(record.logFile, { flags: "a", mode: 0o600 });
  const errors = createWriteStream(record.stderrFile || stderrPath(record.id), { flags: "a", mode: 0o600 });
  record.stderrFile = record.stderrFile || stderrPath(record.id);
  const stage = async (name: BuildRecord["stage"], progress: number, message: string) => { record.stage = name; record.progress = progress; log.write(`\n[PROGRESS ${progress}%] ${message}\n`); await saveBuild(record); };
  const home = path.join(config.dataDir, "home");
  await mkdir(home, { recursive: true });
  // Do not forward admin/webhook secrets or static AWS credentials into repository-controlled scripts.
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: home,
    LANG: "C.UTF-8",
    NODE_ENV: "production",
    CI: "1",
    GRADLE_USER_HOME: path.join(config.dataDir, "cache", "gradle"),
    npm_config_cache: path.join(config.dataDir, "cache", "npm"),
    ANDROID_HOME: process.env.ANDROID_HOME || "/opt/android-sdk",
    ANDROID_SDK_ROOT: process.env.ANDROID_SDK_ROOT || "/opt/android-sdk",
    JAVA_HOME: process.env.JAVA_HOME || "/usr/lib/jvm/java-17-openjdk-amd64",
    TMPDIR: "/tmp"
  };
  const timeout = config.buildTimeoutMs;
  try {
    const memoryLimitRaw = await readFile("/sys/fs/cgroup/memory.max", "utf8").catch(() => "max");
    const memoryCurrentRaw = await readFile("/sys/fs/cgroup/memory.current", "utf8").catch(() => "unknown");
    const memoryLimitBytes = Number(memoryLimitRaw.trim());
    const memoryLimitMb = Number.isFinite(memoryLimitBytes) && memoryLimitBytes > 0 ? Math.floor(memoryLimitBytes / 1024 / 1024) : null;
    const memoryCurrentMb = Number(memoryCurrentRaw.trim()) / 1024 / 1024;
    const gradleHeapMb = memoryLimitMb ? Math.max(384, Math.min(1536, Math.floor(memoryLimitMb * 0.25))) : 1024;
    const metaspaceMb = memoryLimitMb && memoryLimitMb <= 4096 ? 256 : 384;
    const gradleJvmArgs = `-Xmx${gradleHeapMb}m -XX:MaxMetaspaceSize=${metaspaceMb}m -Dfile.encoding=UTF-8`;
    log.write(`Container memory limit: ${memoryLimitMb ? memoryLimitMb + " MB" : "not reported"}; current usage: ${Number.isFinite(memoryCurrentMb) ? Math.round(memoryCurrentMb) + " MB" : "unknown"}; Gradle heap: ${gradleHeapMb} MB; metaspace: ${metaspaceMb} MB; workers: 1\\n`);

    record.status = "running";
    record.startedAt = startedAt;
    await stage("cloning", 5, "Cloning repository");
    await mkdir(path.dirname(workspace), { recursive: true });
    log.write(`APKDeploy build ${record.id}\nRepository: ${record.repoUrl}\nBranch: ${record.branch}\nProject: ${record.projectDir}\n\n`);
    await run("git", ["clone", "--depth", "1", "--branch", record.branch, record.repoUrl, workspace], path.dirname(workspace), env, log, errors, Math.min(timeout, 180_000));
    if (record.commitSha) {
      log.write(`Checking out requested commit ${record.commitSha}\n`);
      await run("git", ["fetch", "--depth", "1", "origin", record.commitSha], workspace, env, log, errors, Math.min(timeout, 180_000));
      await run("git", ["checkout", "--detach", "FETCH_HEAD"], workspace, env, log, errors, 30_000);
    }
    record.commitSha = await runCapture("git", ["rev-parse", "HEAD"], workspace, env, 30_000);
    const projectRoot = path.resolve(workspace, record.projectDir);
    if (!projectRoot.startsWith(path.resolve(workspace) + path.sep) && projectRoot !== path.resolve(workspace)) throw new Error("Project path escapes workspace.");
    const packageJson = path.join(workspace, "package.json");
    const mobilePackage = path.join(projectRoot, "package.json");
    await stage("installing", 20, "Installing npm dependencies");
    if (await existing(packageJson)) {
      await run("npm", ["install", "--no-audit", "--no-fund"], workspace, env, log, errors, timeout);
    } else if (await existing(mobilePackage)) {
      await run("npm", ["install", "--no-audit", "--no-fund"], projectRoot, env, log, errors, timeout);
    } else {
      throw new Error("No package.json found in the repository root or selected project directory.");
    }
    await stage("prebuilding", 40, "Generating native Android project with Expo");
    await run("npx", ["expo", "prebuild", "--platform", "android", "--no-install"], projectRoot, env, log, errors, timeout);
    const androidDir = path.join(projectRoot, "android");
    const gradle = path.join(androidDir, "gradlew");
    if (!(await existing(gradle))) throw new Error("Expo prebuild did not create android/gradlew.");
    await run("chmod", ["u+x", gradle], androidDir, env, log, errors, 30_000);
    const tasks = record.buildTypes.map(type => type === "debug" ? "assembleDebug" : "assembleRelease");
    await stage("gradle", 55, `Running Gradle tasks: ${tasks.join(", ")}`);
    const gradleArgs = [
      "--no-daemon", "--stacktrace", "--info", "--console=plain", "--warning-mode=all",
      "--max-workers=1", "--no-parallel",
      "-Pkotlin.compiler.execution.strategy=in-process",
      `-Dorg.gradle.jvmargs=${gradleJvmArgs}`
    ];
    for (const task of tasks) {
      log.write(`\\nStarting Gradle task: ${task}\\n`);
      await run("./gradlew", [...gradleArgs, task], androidDir, env, log, errors, timeout);
    }
    await stage("uploading", 90, "Uploading APK artifacts to S3");
    for (const type of record.buildTypes) {
      const apk = path.join(androidDir, "app", "build", "outputs", "apk", type, `app-${type}.apk`);
      if (!(await existing(apk))) throw new Error(`Expected APK was not created: ${apk}`);
      record.artifacts.push(await uploadArtifact(apk, record.id));
    }
    record.status = "success";
    record.stage = "complete";
    record.progress = 100;
    log.write("\nBuild completed successfully. APKs uploaded to S3.\n");
  } catch (error) {
    record.status = "failed";
    record.stage = "failed";
    record.error = error instanceof Error ? error.message : "Unknown build failure";
    log.write(`\nBUILD FAILED: ${record.error}\n`);
  } finally {
    record.finishedAt = new Date().toISOString();
    record.durationMs = Date.now() - startedMs;
    await saveBuild(record);
    if (record.status === "success") {
      await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    } else {
      log.write(`Failed workspace retained for diagnosis: ${workspace}\\n`);
    }
    log.end();
    errors.end();
  }
}
