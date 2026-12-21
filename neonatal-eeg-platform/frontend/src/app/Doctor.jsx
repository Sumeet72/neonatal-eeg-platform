import React, { useEffect, useState } from "react";
import { clock, request } from "../api";
import About from "../research/About";
import Viewer from "../research/Viewer";
import Care from "./Care";
import ReportEditor from "./ReportEditor";
import { BabyForm, BabyRecord } from "./Baby";
import Shell from "./Shell";
import { Appointments, Messages, Notifications } from "./Shared";
import { Avatar, BabyAvatar, Card, Empty, Field, Form, Listing, Loading, Phone, Problem, day, go, useAction, useFeedback, useLoad, useSession } from "./ui";

const STATUS = { not_run: "Not analysed", queued: "Waiting", running: "Analysing", completed: "Analysed", failed: "Failed" };

function Recordings({ rows }) {
  if (!rows.length) return <Empty icon="pulse" title="No recordings yet"><button className="primary-button compact" onClick={() => go("upload")}>Upload EEG</button></Empty>;
  return <Listing rows={rows} text={(r) => `${r.patient} ${r.filename} ${STATUS[r.status]}`} label="Search recordings">{(shown) => <div className="table-wrap"><table className="stack"><thead><tr><th>Baby</th><th>Recording</th><th>Length</th><th>Status</th><th>Flagged</th><th /></tr></thead><tbody>{shown.map((r) => <tr key={r.recording_id}><td data-th="Baby"><span className="person small"><BabyAvatar id={r.baby_id} name={r.patient} size={32} />{r.patient}</span></td><td data-th="Recording">{r.filename}</td><td data-th="Length">{clock(r.duration_seconds)}</td><td data-th="Status">{STATUS[r.status]}</td><td data-th="Flagged">{r.summary ? `${r.summary.windows_positive} of ${r.summary.windows_scored} windows` : "–"}</td><td><button className="secondary-button" onClick={() => go(`recordings/${r.recording_id}`)}>Open</button></td></tr>)}</tbody></table></div>}</Listing>;
}

function Dashboard() {
  const [d, error, reload] = useLoad("/dashboard", 20000);
  const [rows] = useLoad("/analyses", 20000);
  const tiles = [["Babies in your care", d?.babies, "patients"], ["Requests waiting", d?.requests, "patients"], ["Report drafts", d?.drafts, "reports"], ["Urgent alerts not confirmed", d?.unconfirmed_alerts, "care"]];
  return <><Problem text={error} retry={reload} />
    {d && !d.model.available && <div className="message" role="alert">{d.model.message}</div>}
    {d?.model.available && !d.model.is_final && <div className="notice-box"><strong>Development model</strong><p>{d.model.note}</p></div>}
    <div className="tiles">{tiles.map(([label, value, to]) => <button key={label} onClick={() => go(to)}><span>{label}</span><strong>{value ?? "…"}</strong></button>)}</div>
    <Card title="Recent recordings" action={<button className="primary-button compact" onClick={() => go("upload")}>Upload EEG</button>}>{rows ? <Recordings rows={rows.slice(0, 8)} /> : <Loading />}</Card></>;
}

function Patients({ id }) {
  const { token, babies, refreshBabies } = useSession();
  const { confirm } = useFeedback();
  const [requests, error, reloadRequests] = useLoad("/link-requests", 20000);
  const act = useAction();
  if (id === "new") return <><div className="notice-box">Use this only when no parent account exists yet. Reports, alerts and prescriptions need a linked parent, who adds the baby from their own account.</div><BabyForm onCancel={() => go("patients")} onSaved={(b) => go(`patients/${b.id}`)} /></>;
  const decide = async (r, accept) => { if (!accept && !await confirm({ title: `Decline ${r.parent_name}'s request?`, text: "The parent is told and can choose another doctor.", action: "Decline", danger: true })) return; act.run(async () => { await request(`/link-requests/${r.id}/decide`, { token, json: { accept } }); await refreshBabies(); reloadRequests(); }, accept ? "Request accepted." : "Request declined."); };
  const end = async (b) => { if (await confirm({ title: `End your link with ${b.full_name}?`, text: "You lose access to this record at once, and open appointments are cancelled.", action: "End link", danger: true })) act.run(async () => { await request(`/babies/${b.id}/end-link`, { token, method: "POST" }); go("patients"); await refreshBabies(); }, "The link has ended."); };
  if (id) return <BabyRecord key={id} id={id} actions={(b) => <><button className="primary-button compact" onClick={() => go(`upload/${id}`)}>Upload EEG</button>{b.parent_id && <><button className="secondary-button" onClick={() => go("messages")}>Message parent</button><button className="secondary-button" onClick={() => go("care")}>Alert or prescription</button></>}<button className="secondary-button" disabled={act.busy} onClick={() => end(b)}>End link</button></>} />;
  return <><Problem text={error} retry={reloadRequests} />
    {requests?.length > 0 && <Card title="Waiting for your answer"><div className="rows">{requests.map((r) => <div className="row" key={r.id}><Avatar name={r.baby_name} /><div><strong>{r.baby_name}</strong><span>From {r.parent_name}. Born {day(r.date_of_birth)}{r.hospital_name ? `, ${r.hospital_name}` : ""}</span>{r.reason && <span>{r.reason}</span>}</div><div className="button-row"><button className="primary-button compact" disabled={act.busy} onClick={() => decide(r, true)}>Accept</button><button className="secondary-button" disabled={act.busy} onClick={() => decide(r, false)}>Decline</button></div></div>)}</div></Card>}
    <Card title="Babies in your care" action={<button className="secondary-button" onClick={() => go("patients/new")}>Add without a parent</button>}>{!babies ? <Loading /> : !babies.length ? <Empty icon="users" title="No babies yet">Parents choose you from their account and you accept here.</Empty> : <Listing rows={babies} text={(b) => `${b.full_name} ${b.patient_id} ${b.parent_name}`} label="Search patients">{(shown) => <div className="rows">{shown.map((b) => <div className="row" key={b.id}><Avatar name={b.full_name} sex={b.sex} /><div><strong>{b.full_name}</strong><span>{b.patient_id}, born {day(b.date_of_birth)}. {b.parent_name ? `Parent: ${b.parent_name}` : "No parent account"}</span></div><button className="secondary-button" onClick={() => go(`patients/${b.id}`)}>Open</button></div>)}</div>}</Listing>}</Card></>;
}

function Upload({ id }) {
  const { token, babies } = useSession();
  const send = async (v) => { const form = new FormData(); form.append("baby_id", v.baby_id); form.append("file", v.file); go(`recordings/${(await request("/eeg/upload", { token, form })).recording.id}`); };
  return <Card title="Upload a recording" note="EDF file with F3, F4, C3, C4, O1, O2, T3, T4 and Cz, sampled at 100 Hz or more and at least 30 seconds long.">
    {!babies ? <Loading /> : !babies.length ? <Empty icon="users" title="No babies in your care yet"><button className="primary-button compact" onClick={() => go("patients")}>Go to patients</button></Empty> : <Form submit="Upload and open" success="Recording uploaded." onSubmit={send}>
      <Field label="Baby"><select name="baby_id" required defaultValue={id || ""}><option value="">Choose a baby</option>{babies.map((b) => <option key={b.id} value={b.id}>{b.full_name} ({b.patient_id})</option>)}</select></Field>
      <Field label="EDF recording"><input type="file" name="file" accept=".edf" required data-empty="Choose the EDF file." /></Field></Form>}</Card>;
}

function Profile() {
  const { token, user, refresh } = useSession();
  const p = user.profile || {};
  const text = (name, label, required, wide) => <Field label={label} wide={wide}><input name={name} required={required} maxLength={120} defaultValue={p[name]} /></Field>;
  return <Card title="Your details" note="These appear on reports and prescriptions."><dl className="facts"><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Registration number</dt><dd>{p.registration_number}</dd></dl>
    <Form submit="Save" success="Your details are saved." onSubmit={async (v) => { await request("/profile", { token, method: "PUT", json: { phone: "", ...v } }); await refresh(); }}><div className="form-grid">{text("specialty", "Specialty", true)}{text("qualification", "Qualification")}{text("clinic_name", "Clinic or hospital", true)}<Phone required initial={p.phone} />{text("clinic_address", "Clinic address", false, true)}</div></Form></Card>;
}

function RecordingList() {
  const [rows, error, reload] = useLoad("/analyses", 10000);
  return <Card title="All recordings" action={<button className="primary-button compact" onClick={() => go("upload")}>Upload EEG</button>}><Problem text={error} retry={reload} />{rows ? <Recordings rows={rows} /> : <Loading />}</Card>;
}

const PAGES = [["dashboard", "Dashboard", "home"], ["patients", "Patients", "users"], ["recordings", "EEG Recordings", "pulse"], ["reports", "Reports", "file"], ["care", "Care & Alerts", "alert"], ["messages", "Messages", "chat"], ["appointments", "Appointments", "calendar"], ["notifications", "Notifications", "bell"], ["profile", "Profile & Settings", "user"], ["about", "About & Research", "info"]];
export default function Doctor({ path }) {
  const { token, babies } = useSession();
  const [page, id] = path.split("/");
  const upload = page === "upload", found = PAGES.find(([k]) => k === (upload ? "recordings" : page)) || PAGES[0];
  const detail = upload ? "Upload EEG" : page === "recordings" && id ? "Recording" : page === "reports" && id ? "Report" : page === "patients" && id ? (id === "new" ? "Add a baby" : babies?.find((b) => b.id === id)?.full_name) : "";
  const view = { patients: <Patients id={id} />, upload: <Upload id={id} />, recordings: id ? <Viewer key={id} id={id} token={token} /> : <RecordingList />, reports: <ReportEditor key={id} id={id} />, care: <Care first={id} />, messages: <Messages id={id} />, appointments: <Appointments />, notifications: <Notifications />, profile: <Profile />, about: <About /> }[page] || <Dashboard />;
  return <Shell pages={PAGES} home="dashboard" title={found[1]} detail={detail}>{view}</Shell>;
}
