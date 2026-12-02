export type BuildType = "debug" | "release";
export type BuildStatus = "queued" | "running" | "success" | "failed";
export type BuildStage = "queued" | "cloning" | "installing" | "prebuilding" | "gradle" | "uploading" | "complete" | "failed";

export interface BuildRequest {
  repoUrl: string;
  branch: string;
  projectDir: string;
  buildTypes: BuildType[];
  triggeredBy: "manual" | "webhook";
  commitSha?: string;
}

export interface ArtifactRecord {
  fileName: string;
  s3Key: string;
  size: number;
  sha256: string;
}

export interface BuildRecord {
  id: string;
  repoUrl: string;
  owner: string;
  repository: string;
  branch: string;
  projectDir: string;
  commitSha?: string;
  buildTypes: BuildType[];
  status: BuildStatus;
  stage?: BuildStage;
  progress?: number;
  stderrFile?: string;
  triggeredBy: "manual" | "webhook";
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  artifacts: ArtifactRecord[];
  logFile: string;
  error?: string;
}
