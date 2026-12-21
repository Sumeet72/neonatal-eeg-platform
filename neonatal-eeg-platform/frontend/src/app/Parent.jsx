import React, { useState } from "react";
import { download, request } from "../api";
import About from "../research/About";
import { BabyForm, BabyPicker, BabyRecord } from "./Baby";
import Icon from "./icons";
import Shell, { Note } from "./Shell";
import { Appointments, Messages, Notifications, Prescription, ReportBody } from "./Shared";
import { Avatar, BabyAvatar, Badge, Card, Empty, Field, Form, Listing, Loading, Phone, Problem, Tick, at, day, go, useAction, useFeedback, useLoad, useSession } from "./ui";

const forBaby = (rows, babyId) => (rows || []).filter((r) => !babyId || r.baby_id === babyId);

function FindDoctor({ baby }) {
  const { token, refreshBabies } = useSession();
  const [doctors, error, reload] = useLoad("/doctors");
  const send = async (v) => { await request(`/babies/${baby.id}/request-doctor`, { token, json: { ...v, consent: v.consent === "on" } }); await refreshBabies(); };
  return <Card title="Connect with a doctor" note="The doctor sees the record only after accepting your request."><Problem text={error} retry={reload} />
    {!doctors ? <Loading /> : !doctors.length ? <Empty icon="users" title="No doctor has joined yet">Your account works without one. You can add babies and upload documents now. Ask your doctor to create an account here. You will get a notification when a doctor joins.</Empty> : <Form submit="Send request" success="Request sent." onSubmit={send}>
      <Field label="Doctor"><select name="doctor_id" required defaultValue=""><option value="">Choose a doctor</option>{doctors.map((d) => <option key={d.id} value={d.id}>{[d.name, d.specialty, d.clinic_name].filter(Boolean).join(", ")}</option>)}</select></Field>
      <Field label="Reason"><textarea name="reason" rows={2} maxLength={600} /></Field>
      <Tick name="consent" required empty="Your permission is needed before a doctor can see the record.">I allow this doctor to see this baby's details, documents and EEG records. I can end this at any time.</Tick></Form>}</Card>;
}

function Babies({ id }) {
  const { token, babies, refreshBabies } = useSession();
  const { confirm } = useFeedback();
  const act = useAction();
  const [editing, setEditing] = useState(null);
  if (id === "new") return <BabyForm onCancel={() => go("babies")} onSaved={(b) => go(`babies/${b.id}`)} />;
  if (editing) return <BabyForm baby={editing} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />;
  const end = async (b) => { if (await confirm({ title: b.link.status === "requested" ? "Withdraw this request?" : `End ${b.link.doctor_name}'s access?`, text: b.link.status === "requested" ? "You can send a new request afterwards." : "The doctor can no longer open this record, and open appointments are cancelled. Your own records stay.", action: b.link.status === "requested" ? "Withdraw request" : "End access", danger: true })) act.run(async () => { await request(`/babies/${b.id}/end-link`, { token, method: "POST" }); await refreshBabies(); }, "Done."); };
  if (id) return <BabyRecord key={id} id={id} extra={(b) => !b.link && <FindDoctor baby={b} />} actions={(b) => <><button className="secondary-button" onClick={() => setEditing(b)}>Edit details</button>{b.link && <button className="secondary-button" disabled={act.busy} onClick={() => end(b)}>{b.link.status === "requested" ? "Withdraw request" : "End doctor access"}</button>}</>} />;
  return <>{!babies ? <Card><Loading /></Card> : !babies.length ? <Card><Empty icon="baby" title="No babies added yet">Add your baby's details, then connect with a doctor.<br /><button className="primary-button compact" onClick={() => go("babies/new")}>Add a baby</button></Empty></Card> : <>
    <div className="page-actions"><button className="primary-button compact" onClick={() => go("babies/new")}><Icon name="plus" size={18} /> Add a baby</button></div>
    <div className="baby-grid">{babies.map((b) => <button className="baby-card" key={b.id} onClick={() => go(`babies/${b.id}`)}><Avatar name={b.full_name} sex={b.sex} size={60} /><span><strong>{b.full_name}</strong><span>Born {day(b.date_of_birth)}</span><span>{b.patient_id}</span><Badge tone={b.link?.status === "active" ? "good" : "warn"}>{b.link?.status === "active" ? b.link.doctor_name : b.link ? "Request sent" : "No doctor yet"}</Badge></span></button>)}</div></>}</>;
}

function Overview() {
  const { babies, babyId } = useSession();
  const [notes] = useLoad("/notifications", 15000);
  const [chats] = useLoad("/conversations", 15000);
  const [reminders] = useLoad("/reminders", 30000);
  const unread = forBaby(chats, babyId).reduce((n, c) => n + c.unread, 0);
  const due = forBaby(reminders, babyId).flatMap((r) => r.events.filter((e) => !e.done_at)).length;
  if (!babies) return <Card><Loading lines={5} /></Card>;
  if (!babies.length) return <Card title="Welcome"><ol className="steps"><li><b>Add your baby</b> with the birth details you know.</li><li><b>Choose a doctor</b> and give permission.</li><li><b>Stay in touch</b>: reports, messages and appointments appear here.</li></ol><button className="primary-button compact" onClick={() => go("babies/new")}>Add your baby</button></Card>;
  return <><BabyPicker />
    {notes?.urgent.map((n) => <div key={n.id} className="urgent" role="alert"><strong>Urgent alert from {n.doctor_name}</strong><p>{n.reason}</p><small>{at(n.created_at)}</small><button className="primary-button compact danger" onClick={() => go("alerts")}>Read it now</button></div>)}
    {babies.filter((b) => !babyId || b.id === babyId).map((b) => <Card key={b.id} title={<span className="person small"><Avatar name={b.full_name} sex={b.sex} size={48} /><span>{b.full_name}<small>Born {day(b.date_of_birth)}</small></span></span>} action={<button className="secondary-button" onClick={() => go(`babies/${b.id}`)}>Open record</button>}>
      <div className="tiles"><button onClick={() => go(`babies/${b.id}`)}><span><Icon name="user" size={16} /> Doctor</span><strong>{b.link?.status === "active" ? b.link.doctor_name : b.link ? "Request sent" : "Choose a doctor"}</strong></button>
        <button onClick={() => go(`babies/${b.id}`)}><span><Icon name="pulse" size={16} /> EEG recording</span><strong>{b.recording_status}</strong></button>
        <button onClick={() => go(b.latest_report ? `reports/${b.latest_report.id}` : "reports")}><span><Icon name="file" size={16} /> Latest report</span><strong>{b.latest_report ? at(b.latest_report.approved_at) : "None yet"}</strong></button>
        <button onClick={() => go("appointments")}><span><Icon name="calendar" size={16} /> Next appointment</span><strong>{b.next_appointment ? at(b.next_appointment.starts_at) : "None"}</strong></button></div></Card>)}
    <div className="tiles"><button onClick={() => go("messages")}><span><Icon name="chat" size={16} /> Unread messages</span><strong>{unread}</strong></button><button onClick={() => go("reminders")}><span><Icon name="clock" size={16} /> Reminders due</span><strong>{due}</strong></button></div>
    <Card title="Latest activity" action={<button className="text-action" onClick={() => go("notifications")}>See all</button>}>{!notes ? <Loading /> : !notes.items.length ? <p className="muted">Nothing yet.</p> : notes.items.filter((n) => !babyId || n.baby_id === babyId).slice(0, 5).map((n) => <Note key={n.id} n={n} onOpen={() => n.link && go(n.link)} />)}</Card></>;
}

function Reports({ id }) {
  const { token, babies, babyId } = useSession();
  const [rows, error, reload] = useLoad("/reports", 30000);
  const [report, problem, retry] = useLoad(id ? `/reports/${id}` : null);
  const [docs, , reloadDocs] = useLoad("/documents");
  const act = useAction();
  const save = (r) => act.run(() => download(`/reports/${r.id}/pdf`, token, `${r.report_no}_v${r.version}.pdf`), "Report downloaded.");
  if (id) return <Card title={report && <span className="person small"><BabyAvatar id={report.baby_id} name={report.baby_name} /><span>{report.baby_name}<small>{report.report_no}, version {report.version}, from {report.doctor_name}</small></span></span>}>
    <Problem text={problem} retry={retry} />{!report ? !problem && <Loading lines={6} /> : <>{report.status === "superseded" && <div className="message">A newer version of this report has replaced this one.</div>}
      <div className="button-row"><button className="primary-button compact" disabled={act.busy} onClick={() => save(report)}>Download PDF</button>{report.status === "approved" && <button className="secondary-button" onClick={() => go(`words/${report.id}`)}>Explain this report</button>}<button className="secondary-button" onClick={() => go("messages")}>Ask the doctor</button></div>
      <ReportBody report={report} /></>}</Card>;
  const mine = forBaby(rows, babyId), kept = forBaby(docs, babyId);
  return <><BabyPicker /><Problem text={error} retry={reload} />
    <Card title="Reports from your doctor" note="Only reports that a doctor has approved appear here.">{!rows ? <Loading /> : !mine.length ? <Empty icon="file" title="No reports yet">You will be notified when your doctor shares one.</Empty> : <Listing rows={mine} text={(r) => `${r.baby_name} ${r.report_no} ${r.doctor_name}`} label="Search reports">{(shown) => <div className="rows">{shown.map((r) => <div className="row" key={r.id}><BabyAvatar id={r.baby_id} name={r.baby_name} /><div><strong>{r.baby_name}, {r.report_no}</strong><span>Version {r.version}, {r.doctor_name}, {at(r.approved_at)}</span></div><Badge tone={r.status === "approved" ? "good" : ""}>{r.status === "approved" ? "Current" : "Older version"}</Badge><div className="button-row"><button className="primary-button compact" onClick={() => go(`reports/${r.id}`)}>Open</button><button className="secondary-button" onClick={() => save(r)}>PDF</button></div></div>)}</div>}</Listing>}</Card>
    <Card title="Your own documents" note="Keep copies of earlier reports here. Your baby's connected doctor can see them.">
      {kept.length > 0 && <div className="rows">{kept.map((d) => <div className="row" key={d.id}><BabyAvatar id={d.baby_id} name={d.baby_name} /><div><strong>{d.title}</strong><span>{d.baby_name}, {at(d.created_at)}</span></div><button className="secondary-button" onClick={() => act.run(() => download(`/documents/${d.id}/download`, token, d.filename))}>Download</button></div>)}</div>}
      {babies?.length > 0 ? <Form reset submit="Upload" success="Document uploaded." onSubmit={async (v) => { const form = new FormData(); Object.entries(v).forEach(([k, x]) => form.append(k, x)); await request("/documents", { token, form }); reloadDocs(); }}><div className="form-grid"><Field label="Baby"><select name="baby_id" required>{babies.map((b) => <option key={b.id} value={b.id}>{b.full_name}</option>)}</select></Field><Field label="Title"><input name="title" maxLength={180} /></Field><Field label="File" hint="PDF or picture, up to 10 MB" wide><input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" /></Field></div></Form> : <p className="muted">Add your baby first.</p>}</Card></>;
}

function Alerts() {
  const { token, babyId } = useSession();
  const [alerts, error, reload] = useLoad("/alerts", 20000);
  const act = useAction();
  const mine = forBaby(alerts, babyId);
  return <><BabyPicker /><Problem text={error} retry={reload} /><Card title="Alerts and recommendations from your doctor">{!alerts ? <Loading /> : !mine.length ? <Empty icon="alert" title="No alerts">Messages that need your attention will appear here.</Empty> : <Listing rows={mine} text={(a) => `${a.reason} ${a.instructions} ${a.baby_name}`} label="Search alerts">{(shown) => shown.map((a) => <div key={a.id} className={a.priority === "urgent" && !a.acknowledged_at ? "urgent" : "record"}>
    <div className="section-heading"><div className="person small"><BabyAvatar id={a.baby_id} name={a.baby_name} /><div><h3>{a.reason}</h3><p>{a.doctor_name}, about {a.baby_name}, {at(a.created_at)}</p></div></div><Badge tone={{ urgent: "bad", important: "warn" }[a.priority]}>{{ urgent: "Urgent", important: "Important", normal: "Normal" }[a.priority]}</Badge></div>
    <p className="keep-lines">{a.instructions}</p>{a.acknowledged_at ? <p className="muted">You confirmed this on {at(a.acknowledged_at)}.</p> : <button className="primary-button compact" disabled={act.busy} onClick={() => act.run(async () => { await request(`/alerts/${a.id}/acknowledge`, { token, method: "POST" }); reload(); }, "Your doctor can now see that you read this.")}>I have read this</button>}</div>)}</Listing>}</Card></>;
}

function Prescriptions() {
  const { token, babyId } = useSession();
  const [rows, error, reload] = useLoad("/prescriptions", 20000);
  const act = useAction();
  const mine = forBaby(rows, babyId), active = mine.filter((r) => r.status === "issued"), old = mine.filter((r) => r.status !== "issued");
  return <><BabyPicker /><Problem text={error} retry={reload} /><Card title="Active prescriptions" note="Only your doctor can change a prescription.">{!rows ? <Loading /> : !active.length ? <Empty icon="pill" title="No active prescriptions" /> : active.map((r) => <Prescription key={r.id} rx={r}>{!r.received_at && <button className="primary-button compact" disabled={act.busy} onClick={() => act.run(async () => { await request(`/prescriptions/${r.id}/received`, { token, method: "POST" }); reload(); }, "Receipt confirmed.")}>I received this</button>}</Prescription>)}</Card>
    {old.length > 0 && <Card title="Previous prescriptions"><Listing rows={old} size={4} text={(r) => `${r.rx_no} ${r.items.map((i) => i.medicine).join(" ")}`} label="Search previous prescriptions">{(shown) => shown.map((r) => <Prescription key={r.id} rx={r} />)}</Listing></Card>}</>;
}

function Reminders() {
  const { token, babyId } = useSession();
  const [rows, error, reload] = useLoad("/reminders", 20000);
  const act = useAction();
  const mine = forBaby(rows, babyId), events = mine.flatMap((r) => r.events.map((e) => ({ ...e, r })));
  const due = events.filter((e) => !e.done_at), done = events.filter((e) => e.done_at).sort((a, b) => (a.due_at < b.due_at ? 1 : -1));
  return <><BabyPicker /><Problem text={error} retry={reload} />
    <Card title="Due now" note="A medicine reminder comes only from a prescription your doctor has approved. Always follow the prescription itself.">{!rows ? <Loading /> : !due.length ? <Empty icon="clock" title="Nothing is due now" /> : <div className="rows">{due.map((e) => <div className="row" key={e.id}><BabyAvatar id={e.r.baby_id} name={e.r.baby_name} /><div><strong>{e.r.title}</strong><span>{e.r.baby_name}, due {at(e.due_at)}</span>{e.r.note && <span>{e.r.note}</span>}{!e.r.active && <span>This plan was stopped. Ask your doctor before following it.</span>}</div><button className="primary-button compact" disabled={act.busy} onClick={() => act.run(async () => { await request(`/reminder-events/${e.id}/done`, { token, method: "POST" }); reload(); }, "Marked as done.")}>Mark as done</button></div>)}</div>}</Card>
    <Card title="Reminder plans">{!mine.length ? <p className="muted">Your doctor has not set any reminders.</p> : <div className="rows">{mine.map((r) => <div className="row" key={r.id}><BabyAvatar id={r.baby_id} name={r.baby_name} /><div><strong>{r.title}</strong><span>{r.times.join(", ")} each day, {day(r.start_date)} to {day(r.end_date)}, set by {r.doctor_name}</span></div><Badge tone={r.active ? "good" : ""}>{r.active ? "Active" : "Stopped"}</Badge></div>)}</div>}</Card>
    {done.length > 0 && <Card title="Done"><Listing rows={done} text={(e) => e.r.title} label="Search finished reminders">{(shown) => <div className="rows">{shown.map((e) => <div className="row" key={e.id}><div><strong>{e.r.title}</strong><span>Due {at(e.due_at)}, done {at(e.done_at)}</span></div></div>)}</div>}</Listing></Card>}</>;
}

function Assistant({ id }) {
  const { token } = useSession();
  const [state, error, reload] = useLoad("/assistant");
  const [reports] = useLoad("/reports");
  const [report, setReport] = useState(id || "");
  const act = useAction();
  const current = (reports || []).filter((r) => r.status === "approved");
  const ask = async (text, about = report) => { await request("/assistant", { token, json: { question: text, report_id: about || null } }); await reload(); setTimeout(() => [...document.querySelectorAll(".qa")].at(-1)?.scrollIntoView({ block: "center" }), 50); };
  return <Card title="Medical word assistant" note="It explains medical words and reports that your doctor has approved. It cannot diagnose your baby, advise on medicines, or replace your doctor."><Problem text={error} retry={reload} />
    {state?.model_available && <label className="tick"><input type="checkbox" checked={state.consent} onChange={(e) => act.run(async () => { await request("/profile/assistant", { token, method: "PUT", json: { allowed: e.target.checked } }); reload(); })} /><span>Use Anthropic's Claude for fuller answers. Your question and the chosen report's text are then sent to Anthropic. The name, birth date and patient ID fields are not sent, but names typed inside the text would be.</span></label>}
    <div aria-live="polite">{!state ? !error && <Loading /> : state.history.map((h) => <div className="qa" key={h.id}><p className="asked">{h.question}</p>{h.parts.map((p, i) => <div key={i} className={`answer ${p.kind}`}><strong>{p.title}</strong><p className="keep-lines">{p.text}</p></div>)}</div>)}</div>
    <Form reset submit="Ask" onSubmit={(v) => ask(v.question)} actions={<>{report && <button type="button" className="secondary-button" disabled={act.busy} onClick={() => act.run(() => ask("Explain my report"))}>Explain the whole report</button>}<button type="button" className="secondary-button" onClick={() => go("messages")}>Ask the doctor instead</button></>}>
      <Field label="Report"><select value={report} onChange={(e) => setReport(e.target.value)}><option value="">General question</option>{current.map((r) => <option key={r.id} value={r.id}>{r.baby_name}, {r.report_no}</option>)}</select></Field>
      <Field label="Your question"><input name="question" required minLength={2} maxLength={1000} placeholder="e.g. What does background activity mean?" /></Field></Form>
    <details><summary>Words it can explain</summary><div className="chips">{state?.terms.map((t) => <button key={t} onClick={() => act.run(() => ask(`What does ${t} mean?`, ""))}>{t}</button>)}</div></details></Card>;
}

function Settings() {
  const { token, user, refresh, logout } = useSession();
  return <><Card title="Your details"><dl className="facts"><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd></dl>
    <Form submit="Save" success="Your details are saved." onSubmit={async (v) => { await request("/profile", { token, method: "PUT", json: { phone: v.phone || "" } }); await refresh(); }}><Phone required initial={user.profile?.phone} /></Form></Card>
    <Card title="Password" note="Log out, then choose Forgot password to set a new one with a code sent to your email. All other devices are signed out."><button className="secondary-button" onClick={logout}>Log out</button></Card></>;
}

const PAGES = [["overview", "Overview", "home"], ["babies", "My Babies", "baby"], ["reports", "EEG Reports", "file"], ["messages", "Doctor Communication", "chat"], ["appointments", "Appointments", "calendar"], ["prescriptions", "Prescriptions", "pill"], ["alerts", "Medical Alerts", "alert"], ["reminders", "Medication Reminders", "clock"], ["words", "Word Assistant", "book"], ["notifications", "Notifications", "bell"], ["profile", "Profile & Settings", "user"], ["about", "About", "info"]];
export default function Parent({ path }) {
  const { babies } = useSession();
  let [page, id] = path.split("/");
  if (page === "updates") page = "alerts";
  const found = PAGES.find(([k]) => k === page) || PAGES[0];
  const detail = page === "babies" && id ? (id === "new" ? "Add a baby" : babies?.find((b) => b.id === id)?.full_name) : page === "reports" && id ? "Report" : "";
  const view = { babies: <Babies key={id} id={id} />, reports: <Reports key={id} id={id} />, messages: <Messages id={id} />, appointments: <Appointments />, prescriptions: <Prescriptions />, alerts: <Alerts />, reminders: <Reminders />, words: <Assistant key={id} id={id} />, notifications: <Notifications />, profile: <Settings />, about: <About /> }[page] || <Overview />;
  return <Shell pages={PAGES} home="overview" title={found[1]} detail={detail} emergency>{view}</Shell>;
}
