"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Artifact = { fileName: string; s3Key: string; size: number; sha256: string };
type Build = { id: string; owner: string; repository: string; repoUrl: string; branch: string; projectDir: string; buildTypes: string[]; status: string; stage?: string; progress?: number; triggeredBy: string; createdAt: string; durationMs?: number; artifacts: Artifact[]; error?: string };
const tokenKey = "apkdeploy_admin_token";

export default function Home() {
  const [token, setToken] = useState("");
  const [repoUrl, setRepoUrl] = useState("https://github.com/smilekison/DeepSleep");
  const [branch, setBranch] = useState("main");
  const [projectDir, setProjectDir] = useState("apps/mobile");
  const [types, setTypes] = useState<string[]>(["debug"]);
  const [builds, setBuilds] = useState<Build[]>([]);
  const [logs, setLogs] = useState<{id:string;text:string;stream:"combined"|"stderr"}|null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(tokenKey);
    if (stored) setToken(stored);
    setReady(true);
  }, []);

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const response = await fetch(path, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }, [token]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try { const data = await api("/api/builds"); setBuilds(data.builds); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load builds"); }
  }, [api, token]);

  useEffect(() => {
    if (!token || !ready) return;
    window.sessionStorage.setItem(tokenKey, token);
    void refresh();
    const interval = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(interval);
  }, [token, ready, refresh]);

  const active = useMemo(() => builds.find(b => b.status === "queued" || b.status === "running"), [builds]);
  const successful = useMemo(() => builds.filter(b => b.status === "success").length, [builds]);

  async function start() {
    if (!token) { setError("Enter your admin token to connect."); return; }
    setLoading(true); setError("");
    try {
      await api("/api/builds", { method: "POST", body: JSON.stringify({ repoUrl, branch, projectDir, buildTypes: types }) });
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not start build"); }
    finally { setLoading(false); }
  }

  async function download(buildId: string, key: string) {
    try {
      const data = await api(`/api/builds/${buildId}/download?key=${encodeURIComponent(key)}`);
      window.location.assign(data.url);
    } catch (e) { setError(e instanceof Error ? e.message : "Download failed"); }
  }

  const showLogs = useCallback(async (buildId: string, stream: "combined" | "stderr" = "combined") => {
    try {
      const suffix = stream === "stderr" ? "?stream=stderr" : "";
      const response = await fetch(`/api/builds/${buildId}/logs${suffix}`, {
        headers: { Authorization: `Bearer ${token}`, "Cache-Control": "no-cache" }
      });
      if (!response.ok) throw new Error("Could not load build logs");
      setLogs({ id: buildId, text: await response.text(), stream });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load logs"); }
  }, [token]);

  useEffect(() => {
    if (!active || !logs || logs.id !== active.id) return;
    const timer = window.setInterval(() => void showLogs(active.id, logs.stream), 1200);
    return () => window.clearInterval(timer);
  }, [active, logs?.id, logs?.stream, showLogs]);

  function toggle(type: string) {
    setTypes(current => current.includes(type) ? current.filter(t => t !== type) : [...current, type]);
  }

  return <main className="shell">
    <header className="topbar"><div className="brand"><div className="logo">A</div> APKDeploy</div><span className="pill">● Self-hosted builder</span></header>
    <section className="hero"><div><div className="eyebrow">Android delivery pipeline</div><h1>Build. Package. Ship.</h1><p className="sub">Your Android builds, on your infrastructure. One place to trigger and track APKs.</p></div></section>
    <section className="stats">
      <div className="stat"><span>Total builds</span><strong>{builds.length}</strong></div>
      <div className="stat"><span>Successful</span><strong>{successful}</strong></div>
      <div className="stat"><span>Active</span><strong>{active ? "01" : "00"}</strong></div>
    </section>
    <section className="grid">
      <div className="panel">
        <h2>Start an Android build</h2>
        <div className="field"><label>GitHub repository URL</label><input value={repoUrl} onChange={e => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repository"/></div>
        <div className="row">
          <div className="field"><label>Branch</label><input value={branch} onChange={e => setBranch(e.target.value)}/></div>
          <div className="field"><label>Project directory</label><input value={projectDir} onChange={e => setProjectDir(e.target.value)} placeholder="." /></div>
        </div>
        <div className="checks"><label><input type="checkbox" checked={types.includes("debug")} onChange={() => toggle("debug")}/> Debug APK</label><label><input type="checkbox" checked={types.includes("release")} onChange={() => toggle("release")}/> Release APK</label></div>
        <button className="btn" disabled={loading || !!active || types.length === 0} onClick={start}>{loading ? "Starting…" : active ? "Build in progress…" : "▶  Start build"}</button>
        <div className="notice">Expo / React Native projects are supported in this MVP. For DeepSleep, keep the project directory set to <b>apps/mobile</b>. Release builds require valid Android signing configuration in the source repository.</div>
        {error && <p className="error">{error}</p>}
      </div>
      <div className="panel">
        <h2>Connection</h2>
        <div className="field"><label>Admin token</label><input type="password" value={token} onChange={e => {setToken(e.target.value); window.sessionStorage.setItem(tokenKey,e.target.value);}} placeholder="APKDEPLOY_ADMIN_TOKEN"/></div>
        <p className="muted">Your token is stored in this browser session only and sent over the API using a bearer header.</p>
        <div className="notice"><b>Storage target</b><br/>S3 · us-east-1<br/>Bucket · smk-apkdeploy<br/>Prefix · apkdeploy/</div>
        <div className="notice"><b>Build engine</b><br/>Single container · single active build<br/>Persistent Gradle and npm caches</div>
      </div>
    </section>
    <section className="panel" style={{marginTop:18}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}><h2 style={{margin:0}}>Recent builds</h2><button className="btn secondary" onClick={() => void refresh()}>Refresh</button></div>
      <div className="buildlist">
        {builds.length === 0 ? <div className="empty">No builds yet. Start with the DeepSleep repository above.</div> : builds.map(build => <article className="build" key={build.id}>
          <div style={{minWidth:0,flex:1}}><strong>{build.owner}/{build.repository}</strong><small>{build.branch} · {build.buildTypes.join(" + ")} · {new Date(build.createdAt).toLocaleString()}</small>
            {build.artifacts.map(artifact => <a className="artifact" href="#" key={artifact.s3Key} onClick={e => {e.preventDefault();void download(build.id,artifact.s3Key);}}>↓ {artifact.fileName} ({(artifact.size/1024/1024).toFixed(1)} MB)</a>)}
            {build.error && <div className="error">{build.error}</div>}
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn secondary" style={{marginTop:8,padding:"6px 9px",fontSize:11}} onClick={() => void showLogs(build.id,"combined")}>{build.status === "running" ? "Live terminal" : "View logs"}</button><button className="btn secondary" style={{marginTop:8,padding:"6px 9px",fontSize:11}} onClick={() => void showLogs(build.id,"stderr")}>Errors only</button></div>\n            {(build.status === "running" || build.status === "queued") && <div style={{marginTop:10}}><div style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#9fb0c4",marginBottom:6}}><span>{build.stage || build.status}</span><b>{build.progress ?? 0}%</b></div><div style={{height:7,background:"#263244",borderRadius:99,overflow:"hidden"}}><div style={{height:"100%",width:`${build.progress ?? 0}%`,background:"#67d5b2",transition:"width .4s"}} /></div></div>}
          </div><span className={`status ${build.status}`}>{build.status}</span>
        </article>)}
      </div>
    </section>
    {logs && <section className="panel" style={{marginTop:18}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><h2>{logs.stream === "stderr" ? "Errors only" : "Build terminal"} · {logs.id.slice(0,8)}</h2><div style={{display:"flex",gap:8}}><button className="btn secondary" onClick={()=>void showLogs(logs.id,"combined")}>All output</button><button className="btn secondary" onClick={()=>void showLogs(logs.id,"stderr")}>Errors only</button><button className="btn secondary" onClick={()=>setLogs(null)}>Close</button></div></div><pre style={{whiteSpace:"pre-wrap",overflowX:"auto",maxHeight:480,overflowY:"auto",font:"11px 'DM Mono',monospace",lineHeight:1.55,color:"#bfd0e2",background:"#080e16",padding:14,borderRadius:9}}>{logs.text || (logs.stream === "stderr" ? "No stderr output captured yet." : "Waiting for build output…")}</pre></section>}
    <footer className="footer"><span>APKDeploy MVP · Build jobs run in this container</span><span>AutoDeploy remains unchanged</span></footer>
  </main>;
}
