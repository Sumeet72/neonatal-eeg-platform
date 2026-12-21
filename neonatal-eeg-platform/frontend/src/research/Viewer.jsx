import React, { useEffect, useState } from "react";
import { clock, download, request } from "../api";
import Bands from "./Bands";
import { SignalPlot, Spectrogram, Timeline } from "./charts";

const CHANNELS = ["F3", "F4", "C3", "C4", "O1", "O2", "T3", "T4", "Cz"];
const NONE = [];

export default function Viewer({ id, token }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [start, setStart] = useState(0);
  const [seconds, setSeconds] = useState(30);
  const [gain, setGain] = useState(100);
  const [visible, setVisible] = useState(CHANNELS);
  const [channel, setChannel] = useState("C3");
  const [signal, setSignal] = useState(null);
  const [spectrum, setSpectrum] = useState(null);
  const [busy, setBusy] = useState(false);
  const active = ["queued", "running"].includes(record?.status);
  const result = record?.status === "completed" ? record.result : null;

  const load = () => request(`/analysis/${id}`, { token }).then(setRecord).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [active, id]);

  useEffect(() => {
    let current = true;
    request(`/analysis/${id}/signal?start=${start}&seconds=${seconds}`, { token })
      .then((d) => current && setSignal(d)).catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [id, start, seconds]);
  const window30 = Math.floor(start / 30);
  useEffect(() => {
    let current = true;
    setSpectrum(null);
    request(`/analysis/${id}/spectrogram?window=${window30}&channel=${channel}`, { token })
      .then((d) => current && setSpectrum(d)).catch(() => current && setSpectrum({ log_power: null, quality: { reasons: ["no full 30-second window here"] } }));
    return () => { current = false; };
  }, [id, window30, channel]);

  async function act(task) {
    setBusy(true);
    setError("");
    try { await task(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const run = () => act(async () => { await request(`/analysis/${id}/run`, { token, method: "POST" }); await load(); });
  const write = () => act(async () => {
    const r = await request("/reports", { token, json: { recording_id: id, start_second: start } });
    window.location.hash = `/reports/${r.id}`;
  });
  const csv = () => act(() => download(`/analysis/${id}/export.csv`, token, `recording_${id}_windows.csv`));

  if (!record) return <section className="content-card">{error ? <div className="message" role="alert">{error}</div> : "Loading recording…"}</section>;
  const duration = record.recording.duration_seconds;
  const move = (value) => setStart(Math.max(0, Math.min(value, Math.max(0, Math.floor(duration - 1)))));
  const s = result?.summary;
  return (
    <>
      <section className="content-card">
        <div className="section-heading">
          <div><h2>{record.recording.filename}</h2><p>{record.recording.patient} · {clock(duration)} · {record.recording.sampling_rate} Hz · {record.recording.channels.length} channels</p></div>
          <div className="button-row">
            <button className="secondary-button" onClick={run} disabled={busy || active}>{active ? "Analysing…" : result ? "Analyse again" : "Run seizure analysis"}</button>
            {result && <button className="secondary-button" onClick={csv} disabled={busy}>Download CSV</button>}
            <button className="primary-button compact" onClick={write} disabled={busy || active}>Write report</button>
          </div>
        </div>
        {error && <div className="message" role="alert">{error}</div>}
        {active && <progress value={record.result?.progress || 0} max="1" aria-label="Analysis progress" />}
        {record.status === "failed" && <div className="message" role="alert">{record.result.error}</div>}
        {result && <>
          {!result.model.is_final && <div className="notice-box"><strong>Development model</strong><p>{result.model.note}</p></div>}
          <p className="headline">{s.windows_positive ? `${s.interval_count} interval${s.interval_count === 1 ? "" : "s"} flagged for review, ${clock(s.flagged_seconds)} in total` : "No window reached the threshold. This does not rule out seizures."}</p>
          <Timeline result={result} start={start} seconds={seconds} onSelect={move} />
          <p className="muted">{s.windows_scored} of {s.windows_total} windows scored{s.windows_unusable ? `, ${s.windows_unusable} skipped for poor signal` : ""}. Model {result.model.version}, {new Date(result.analyzed_at).toLocaleString()}. Scores are not calibrated probabilities.</p>
        </>}
      </section>

      <section className="content-card">
        <div className="section-heading"><h2>EEG signal</h2>
          <div className="button-row">
            <button className="secondary-button" onClick={() => move(start - seconds)} disabled={start === 0}>← Earlier</button>
            <button className="secondary-button" onClick={() => move(start + seconds)} disabled={start + seconds >= duration}>Later →</button>
          </div></div>
        <div className="controls">
          <label>Go to {clock(start)}<input type="range" min="0" max={Math.max(0, Math.floor(duration - 1))} step="1" value={start} onChange={(e) => move(Number(e.target.value))} /></label>
          <label>Show<select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{[5, 10, 30, 60, 120].map((v) => <option key={v} value={v}>{v} seconds</option>)}</select></label>
          <label>Row height<select value={gain} onChange={(e) => setGain(Number(e.target.value))}>{[25, 50, 100, 200, 500].map((v) => <option key={v} value={v}>±{v} µV</option>)}</select></label>
        </div>
        <div className="channel-picks">{CHANNELS.map((c) => <label key={c}><input type="checkbox" checked={visible.includes(c)} onChange={() => setVisible(visible.includes(c) ? visible.filter((v) => v !== c) : CHANNELS.filter((v) => v === c || visible.includes(v)))} />{c}</label>)}</div>
        {signal && <SignalPlot data={signal} visible={visible} flagged={result?.intervals || NONE} gain={gain} />}
        <p className="muted">Unfiltered signal as recorded, centred on zero.{result?.intervals.length ? " Pink background: flagged by the model." : ""}</p>
      </section>

      <section className="content-card">
        <div className="section-heading"><h2>Spectrogram, {clock(window30 * 30)}–{clock(window30 * 30 + 30)}</h2>
          <label>Channel <select value={channel} onChange={(e) => setChannel(e.target.value)}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label></div>
        {!spectrum ? <p>Loading…</p> : spectrum.log_power ? <Spectrogram data={spectrum} /> : <p>Not available: {spectrum.quality.reasons.join(", ")}.</p>}
      </section>

      <Bands id={id} token={token} start={start} />

      {result && <section className="content-card">
        <h2>Flagged intervals</h2>
        {result.intervals.length === 0 ? <p>None.</p> : <div className="table-wrap"><table>
          <thead><tr><th>Start</th><th>End</th><th>Highest score</th><th /></tr></thead>
          <tbody>{result.intervals.map((i) => <tr key={i.start_second}><td>{clock(i.start_second)}</td><td>{clock(i.end_second)}</td><td>{i.max_probability.toFixed(3)}</td>
            <td><button className="secondary-button" onClick={() => move(i.start_second)}>Show signal</button></td></tr>)}</tbody></table></div>}
        <details><summary>All {result.windows.length} windows</summary><div className="table-wrap tall"><table>
          <thead><tr><th>Start</th><th>Score</th><th>Result</th></tr></thead>
          <tbody>{result.windows.map((w) => <tr key={w.index}><td>{clock(w.start_second)}</td><td>{w.usable ? w.probability.toFixed(3) : "–"}</td><td>{w.usable ? (w.prediction ? "Flagged" : "Below threshold") : `Not scored: ${w.quality.join(", ")}`}</td></tr>)}</tbody></table></div></details>
      </section>}
    </>
  );
}
