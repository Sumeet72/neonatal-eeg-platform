import React, { useEffect, useState } from "react";
import { download, request } from "../api";
import { BandTable, ReportBody, Sign } from "./Shared";
import { BabyAvatar, Badge, Card, Empty, Listing, Loading, Problem, at, go, useAction, useFeedback, useLoad, useSession } from "./ui";

const HELP = { clinical_observations: "What you saw in the baby and the recording. Only you can fill this in.", interpretation: "Your own reading of the EEG. Only you can fill this in.", recommendations: "What should happen next. Only you can fill this in." };
const LABEL = { draft: ["Draft", "warn"], approved: ["Approved", "good"], superseded: ["Older version", ""] };

export default function ReportEditor({ id }) {
  const { token } = useSession();
  const [rows, error, reload] = useLoad(id ? null : "/reports");
  const [report, problem, reloadReport] = useLoad(id ? `/reports/${id}` : null);
  const [sections, setSections] = useState(null);
  const [charts, setCharts] = useState(true);
  const [dirty, setDirty] = useState(false);
  const act = useAction();
  const { confirm, toast } = useFeedback();
  useEffect(() => { if (report) { setSections(report.sections); setCharts(report.include_charts); setDirty(false); } }, [report]);
  useEffect(() => {
    const warn = (e) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!id) return <Card title="EEG reports" note="Start a report from a recording's page."><Problem text={error} retry={reload} />
    {!rows ? <Loading /> : !rows.length ? <Empty icon="file" title="No reports yet"><button className="primary-button compact" onClick={() => go("recordings")}>Choose a recording</button></Empty> : <Listing rows={rows} text={(r) => `${r.baby_name} ${r.report_no} ${r.status}`} label="Search reports">{(shown) => <div className="rows">{shown.map((r) => <div className="row" key={r.id}><BabyAvatar id={r.baby_id} name={r.baby_name} /><div><strong>{r.baby_name}, {r.report_no}</strong><span>Version {r.version}, {at(r.approved_at || r.created_at)}{r.opened_at ? `. Parent opened it ${at(r.opened_at)}` : ""}</span></div><Badge tone={LABEL[r.status][1]}>{LABEL[r.status][0]}</Badge><button className="secondary-button" onClick={() => go(`reports/${r.id}`)}>{r.status === "draft" ? "Edit" : "Open"}</button></div>)}</div>}</Listing>}</Card>;
  if (!report || !sections) return <Card><Problem text={problem} />{!problem && <Loading lines={6} />}</Card>;

  const save = async () => { await request(`/reports/${id}`, { token, method: "PUT", json: { sections, include_charts: charts } }); setDirty(false); };
  const head = { title: `Report ${report.report_no}, version ${report.version}`, note: `${report.baby_name} (${report.patient_id})`, action: <Badge tone={LABEL[report.status][1]}>{LABEL[report.status][0]}</Badge> };
  if (report.status !== "draft") return <Card {...head}><Problem text={act.error} /><div className="button-row"><button className="primary-button compact" onClick={() => act.run(() => download(`/reports/${id}/pdf`, token, `${report.report_no}_v${report.version}.pdf`))}>Download PDF</button>
    {report.status === "approved" && <button className="secondary-button" disabled={act.busy} onClick={() => act.run(async () => go(`reports/${(await request(`/reports/${id}/revise`, { token, method: "POST" })).id}`))}>Start a new version</button>}</div><ReportBody report={report} /></Card>;
  const change = (k, v) => { setSections({ ...sections, [k]: v }); setDirty(true); };
  return <><Card {...head}>
    <div className="notice-box">The measured facts below were filled in from the recording. Check them and change anything you disagree with. The software never writes findings, an interpretation or advice.</div>
    {Object.entries(report.section_titles).map(([k, title]) => <div className="report-section" key={k}><label htmlFor={`s-${k}`}><h3>{title}{HELP[k] && !sections[k].trim() ? <Badge tone="warn">To fill in</Badge> : null}</h3></label>{HELP[k] && <p className="muted">{HELP[k]}</p>}
      <textarea id={`s-${k}`} rows={Math.max(3, Math.ceil(sections[k].length / 95))} maxLength={8000} value={sections[k]} onChange={(e) => change(k, e.target.value)} />{k === "frequency" && <BandTable rows={report.facts.bands} />}</div>)}
    <label className="tick"><input type="checkbox" checked={charts} onChange={(e) => { setCharts(e.target.checked); setDirty(true); }} /> Include the EEG picture and charts in the PDF</label>
    <Problem text={act.error} />
    <div className="button-row"><button className="primary-button compact" disabled={act.busy || !dirty} onClick={() => act.run(save, "Draft saved.")}>{dirty ? "Save draft" : "Saved"}</button>
      <button className="secondary-button" disabled={act.busy} onClick={() => act.run(async () => { await save(); await download(`/reports/${id}/preview`, token, `draft_${report.report_no}.pdf`); })}>Preview PDF</button>
      <button className="secondary-button" disabled={act.busy} onClick={async () => { if (await confirm({ title: "Delete this draft?", text: "This cannot be undone.", action: "Delete draft", danger: true })) act.run(async () => { await request(`/reports/${id}`, { token, method: "DELETE" }); setDirty(false); go("reports"); }, "Draft deleted."); }}>Delete draft</button></div></Card>
    <Card title="Approve and send" note="After approval the report cannot be changed. The parent is notified and can download the PDF. You can still make a new version.">
      <Sign what="report" onSign={async (body) => { await save(); await request(`/reports/${id}/approve`, { token, json: body }); await reloadReport(); toast("Report sent to the parent."); window.scrollTo(0, 0); }} /></Card></>;
}
