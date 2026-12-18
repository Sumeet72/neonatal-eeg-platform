import React, { useEffect, useState } from "react";
import { clock, download, request } from "../api";
import About from "./About";
import Performance from "./Performance";
import Viewer from "./Viewer";

const PAGES = [["dashboard", "Dashboard"], ["upload", "Upload EEG"], ["results", "Results and reports"], ["performance", "Model performance"], ["about", "About and research"]];
const STATUS = { not_run: "Not analysed", queued: "Waiting", running: "Analysing", completed: "Completed", failed: "Failed" };
const route = () => window.location.hash.replace(/^#\/?/, "") || "dashboard";
const go = (path) => { window.location.hash = `/${path}`; };

function useLoad(path, token) {
  const [state, setState] = useState({ data: null, error: "" });
  const load = () => request(path, { token }).then((data) => setState({ data, error: "" })).catch((e) => setState({ data: null, error: e.message, status: e.status }));
  useEffect(() => { load(); }, [path]);
  return [state, load];
}

function Recordings({ rows }) {
  if (!rows.length) return <div className="empty-state"><strong>No recordings yet</strong><p>Upload an EDF file to start.</p><button className="primary-button compact" onClick={() => go("upload")}>Upload EEG</button></div>;
  return <div className="table-wrap"><table><thead><tr><th>Recording</th><th>Study ID</th><th>Length</th><th>Status</th><th>Flagged</th><th /></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.recording_id}><td>{r.filename}</td><td>{r.patient}</td><td>{r.duration_seconds ? clock(r.duration_seconds) : "–"}</td><td>{STATUS[r.status] || r.status}</td>
      <td>{r.summary ? `${r.summary.windows_positive} of ${r.summary.windows_scored} windows` : "–"}</td>
      <td>{r.filename.toLowerCase().endsWith(".edf") && <button className="secondary-button" onClick={() => go(`recording/${r.recording_id}`)}>Open</button>}</td></tr>)}</tbody></table></div>;
}

function Dashboard({ token }) {
  const [totals] = useLoad("/dashboard", token);
  const [history] = useLoad("/analyses", token);
  const d = totals.data;
  return <>
    {(totals.error || history.error) && <div className="message" role="alert">{totals.error || history.error}</div>}
    {d && !d.model.available && <div className="message" role="alert">{d.model.message}</div>}
    {d?.model.available && !d.model.is_final && <div className="notice-box"><strong>Development model</strong><p>{d.model.note}</p></div>}
    <section className="stats-grid">{[["Recordings", d?.total_recordings], ["Windows analysed", d?.windows_analyzed], ["Windows flagged", d?.positive_windows], ["Windows not flagged", d?.negative_windows]].map(([k, v]) => <div className="stat-card" key={k}><span>{k}</span><strong>{v === undefined ? "…" : v.toLocaleString()}</strong></div>)}</section>
    <section className="content-card"><div className="section-heading"><h2>Recent recordings</h2><button className="primary-button compact" onClick={() => go("upload")}>Upload EEG</button></div>
      {history.data ? <Recordings rows={history.data.slice(0, 8)} /> : <p>Loading…</p>}</section>
  </>;
}

function Upload({ token }) {
  const [patients, reload] = useLoad("/patients", token);
  const [patient, setPatient] = useState("");
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function addPatient(event) {
    event.preventDefault();
    setBusy("patient"); setError("");
    try {
      const created = await request("/patients", { token, json: { name: name.trim() } });
      await reload();
      setPatient(String(created.id));
      setName("");
    } catch (e) { setError(e.message); } finally { setBusy(""); }
  }
  async function send(event) {
    event.preventDefault();
    setBusy("upload"); setError("");
    const form = new FormData();
    form.append("patient_id", patient);
    form.append("file", file);
    try {
      const done = await request("/eeg/upload", { token, form });
      go(`recording/${done.recording.id}`);
    } catch (e) { setError(e.message); setBusy(""); }
  }
  return <>
    {(error || patients.error) && <div className="message" role="alert">{error || patients.error}</div>}
    <section className="content-card"><h2>1. Choose or add a baby</h2>
      <label htmlFor="patient">Existing record</label>
      <select id="patient" value={patient} onChange={(e) => setPatient(e.target.value)}><option value="">Choose…</option>{(patients.data || []).map((p) => <option key={p.id} value={p.id}>{p.patient_id} – {p.name}</option>)}</select>
      <form className="inline-form" onSubmit={addPatient}><label htmlFor="alias">Or add a new one, using a study alias and not a real name</label>
        <div className="button-row"><input id="alias" value={name} onChange={(e) => setName(e.target.value)} required maxLength="120" placeholder="e.g. Baby 014" /><button className="secondary-button" disabled={!!busy || !name.trim()}>{busy === "patient" ? "Adding…" : "Add"}</button></div></form></section>
    <section className="content-card"><h2>2. Upload the recording</h2>
      <p>EDF file with F3, F4, C3, C4, O1, O2, T3, T4 and Cz, sampled at 100 Hz or more and at least 30 seconds long.</p>
      <form onSubmit={send}><label htmlFor="edf">EDF recording</label><input id="edf" type="file" accept=".edf" required onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <button className="primary-button compact" disabled={!!busy || !file || !patient}>{busy === "upload" ? "Uploading…" : "Upload and open"}</button></form></section>
  </>;
}

function Results({ token }) {
  const [history] = useLoad("/analyses", token);
  const [reports] = useLoad("/reports", token);
  const [error, setError] = useState("");
  const names = Object.fromEntries((history.data || []).map((r) => [r.recording_id, r.filename]));
  return <>
    {(error || history.error || reports.error) && <div className="message" role="alert">{error || history.error || reports.error}</div>}
    <section className="content-card"><h2>All recordings</h2>{history.data ? <Recordings rows={history.data} /> : <p>Loading…</p>}</section>
    <section className="content-card"><h2>PDF reports</h2>
      {!reports.data ? <p>Loading…</p> : !reports.data.length ? <p>No reports yet. Open an analysed recording to create one.</p> : <div className="table-wrap"><table><thead><tr><th>Recording</th><th>Created</th><th /></tr></thead>
        <tbody>{reports.data.map((r) => <tr key={r.id}><td>{names[r.recording_id] || `Recording ${r.recording_id}`}</td><td>{new Date(r.created_at).toLocaleString()}</td><td><button className="secondary-button" onClick={() => download(`/reports/${r.id}/download`, token, `recording_${r.recording_id}_report.pdf`).catch((e) => setError(e.message))}>Download</button></td></tr>)}</tbody></table></div>}</section>
  </>;
}

export default function DoctorApp({ token, onLogout }) {
  const [page, setPage] = useState(route());
  const [session] = useLoad("/me", token);
  useEffect(() => {
    const update = () => { setPage(route()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => { if (session.status === 401) onLogout(); }, [session.status]);
  const recording = page.match(/^recording\/(\d+)$/);
  const title = recording ? "Recording" : (PAGES.find(([k]) => k === page) || PAGES[0])[1];
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand sidebar-brand"><span className="brand-icon">N</span><span>NeuroAI<span className="brand-dot">.</span></span></div>
      <nav aria-label="Main">{PAGES.map(([key, label]) => <button key={key} className={`nav-item ${page === key || (recording && key === "results") ? "active" : ""}`} onClick={() => go(key)}>{label}</button>)}</nav>
      <div className="sidebar-bottom"><button className="nav-item" onClick={onLogout}>Log out</button></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><h1>{title}</h1></header>
      {recording ? <Viewer key={recording[1]} id={recording[1]} token={token} />
        : page === "upload" ? <Upload token={token} /> : page === "results" ? <Results token={token} />
        : page === "performance" ? <Performance /> : page === "about" ? <About /> : <Dashboard token={token} />}
      <p className="disclaimer">Research prototype. Not for diagnosis or treatment decisions.</p>
    </main>
  </div>;
}
