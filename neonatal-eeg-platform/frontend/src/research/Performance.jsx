import React, { useEffect, useState } from "react";
import { request } from "../api";
import { useSession } from "../app/ui";
import { Curve } from "./charts";

const pct = (v) => (v === null || v === undefined ? "–" : `${(100 * v).toFixed(1)}%`);
const num = (v) => (v === null || v === undefined ? "–" : v.toFixed(3));

function Confusion({ tn, fp, fn, tp }) {
  return <div className="table-wrap"><table className="confusion">
    <thead><tr><th /><th>Not flagged</th><th>Flagged</th></tr></thead>
    <tbody><tr><th>No seizure</th><td>{tn.toLocaleString()}</td><td>{fp.toLocaleString()} false alarms</td></tr>
      <tr><th>Seizure</th><td>{fn.toLocaleString()} missed</td><td>{tp.toLocaleString()}</td></tr></tbody></table></div>;
}

function CombinedRun({ run }) {
  const w = run.nathan_at_validation_thresholds.window, e = run.nathan_at_validation_thresholds.event, r = run.nathan_ranking, f = run.final_fit;
  return <section className="content-card">
    <h2>{run.name}</h2>
    <p>{run.model}, trained on both datasets. Five-fold cross-validation with whole babies held out.</p>
    <h3>Stevenson recordings</h3>
    <div className="stats-grid">{[["Sensitivity", pct(w.sensitivity)], ["Specificity", pct(w.specificity)], ["Precision", pct(w.precision)], ["F1", pct(w.f1)], ["Accuracy", pct(w.accuracy)], ["Balanced accuracy", pct(w.balanced_accuracy)], ["ROC-AUC", num(r.pooled_roc_auc)], ["PR-AUC", num(r.pooled_pr_auc)], ["Seizure events found", `${e.events_detected} of ${e.seizure_events}`], ["False alarms per hour", num(e.false_alarms_per_hour)]].map(([k, v]) => <div className="stat-card" key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
    <Confusion {...w} />
    <h3>O'Toole recordings</h3>
    <p>{pct(run.sumit.window_specificity)} of seizure-free windows were correctly left unflagged. {run.sumit.note}</p>
    <div className="table-wrap"><table><thead><tr><th>Seizure-positive recording</th><th>Windows flagged</th><th>Highest score</th></tr></thead>
      <tbody>{run.sumit.positive_recordings.map((p) => <tr key={p.recording}><td>{p.recording}</td><td>{p.windows_above_threshold} of {p.windows}</td><td>{num(p.max_probability)}</td></tr>)}</tbody></table></div>
    {f && <><h3>Training evidence for the final fit</h3><p>{f.failed_requirements.length ? `Failed: ${f.failed_requirements.join("; ")}` : `Passed. ${f.expected.nathan_windows.toLocaleString()} Stevenson windows, ${f.expected.sumit_negative_windows.toLocaleString()} O'Toole windows and ${Object.keys(f.expected.positive_bags).length} seizure-positive O'Toole recordings contributed.`}</p></>}
    <details><summary>Results for each baby</summary><div className="table-wrap tall"><table><thead><tr><th>Baby</th><th>Windows</th><th>Seizure windows</th><th>ROC-AUC</th><th>PR-AUC</th></tr></thead>
      <tbody>{run.subject_results.map((s) => <tr key={s.subject_id}><td>{s.subject_id}</td><td>{s.n}</td><td>{s.tp + s.fn}</td><td>{num(s.roc_auc || null)}</td><td>{num(s.pr_auc || null)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

export default function Performance() {
  const { token } = useSession();
  const [data, setData] = useState(null);
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request("/admin/performance", { token }).then((d) => { setData(d.performance); setModel(d.model); }).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="message" role="alert">{error}</div>;
  if (!data) return <section className="content-card">Loading results…</section>;
  const old = data.historical, sweep = old.resnet18_thresholds, at = old.models.find((m) => m.model.includes("ResNet"));
  return <>
    <section className="content-card"><h2>Model in use</h2>
      {!model ? <p>Loading…</p> : model.available ? <p>{model.version}. {model.note} Threshold {model.threshold.toFixed(2)}.</p> : <p>{model.message}</p>}</section>
    {data.combined_runs.length ? data.combined_runs.map((r) => <CombinedRun key={r.name} run={r} />)
      : <section className="content-card"><h2>Final combined model</h2><p>Not trained yet. Results appear here after cross-validation is finished.</p></section>}
    {at && <section className="content-card"><h2>Older experiment, October 2026</h2><p>{old.note}</p>
      <div className="table-wrap"><table><thead><tr><th>Model</th><th>Accuracy</th><th>Sensitivity</th><th>Specificity</th><th>Precision</th><th>F1</th><th>ROC-AUC</th><th>PR-AUC</th></tr></thead>
        <tbody>{old.models.map((m) => <tr key={m.model}><td>{m.model}</td><td>{pct(m.accuracy)}</td><td>{pct(m.sensitivity)}</td><td>{pct(m.specificity)}</td><td>{pct(m.precision)}</td><td>{pct(m.f1_score)}</td><td>{num(m.roc_auc)}</td><td>{num(m.pr_auc)}</td></tr>)}</tbody></table></div>
      <h3>ResNet-18 at threshold 0.40</h3><Confusion tn={at.TN} fp={at.FP} fn={at.FN} tp={at.TP} />
      {sweep.length > 0 && <div className="curves">
        <Curve title="ROC curve, ResNet-18" xLabel="False-positive rate" yLabel="Sensitivity" baseline={[0, 1]} points={[[1, 1], ...sweep.map((r) => [1 - r.specificity, r.sensitivity]), [0, 0]]} mark={[1 - at.specificity, at.sensitivity]} />
        <Curve title="Precision–recall curve, ResNet-18" xLabel="Sensitivity" yLabel="Precision" baseline={[0.126, 0.126]} points={sweep.map((r) => [r.sensitivity, r.precision])} mark={[at.sensitivity, at.precision]} /></div>}
      <p className="muted">Curves use the 19 saved thresholds. Red dot: threshold 0.40. Dashed line: a model with no skill.</p></section>}
  </>;
}
