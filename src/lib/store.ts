import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";
import type { BuildRecord } from "./types";

const buildsDir = path.join(config.dataDir, "builds");
const statePath = path.join(config.dataDir, "builds.json");

export async function ensureDataDirs() {
  await Promise.all([
    mkdir(buildsDir, { recursive: true }),
    mkdir(path.join(config.dataDir, "workspaces"), { recursive: true }),
    mkdir(path.join(config.dataDir, "logs"), { recursive: true }),
    mkdir(path.join(config.dataDir, "cache", "gradle"), { recursive: true }),
    mkdir(path.join(config.dataDir, "cache", "npm"), { recursive: true })
  ]);
}

export async function listBuilds(): Promise<BuildRecord[]> {
  await ensureDataDirs();
  try {
    const data = JSON.parse(await readFile(statePath, "utf8")) as BuildRecord[];
    return data.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function getBuild(id: string): Promise<BuildRecord | undefined> {
  return (await listBuilds()).find(build => build.id === id);
}

export async function saveBuild(record: BuildRecord): Promise<void> {
  await ensureDataDirs();
  const builds = await listBuilds();
  const next = [record, ...builds.filter(item => item.id !== record.id)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, config.maxRetainedBuilds);
  const temp = `${statePath}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await rename(temp, statePath);
}

export function logPath(id: string) {
  return path.join(config.dataDir, "logs", `${id}.log`);
}

export function stderrPath(id: string) {
  return path.join(config.dataDir, "logs", `${id}.stderr.log`);
}
