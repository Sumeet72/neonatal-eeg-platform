import React, { useEffect, useRef, useState } from "react";
import { download, request } from "../api";
import { BabyPicker } from "./Baby";
import Icon from "./icons";
import { Note } from "./Shell";
import { BabyAvatar, Badge, Card, Empty, Field, Form, Listing, Loading, Problem, Tick, at, go, today, useAction, useFeedback, useLoad, useSession } from "./ui";
import VideoCall from "./VideoCall";

export function Messages({ id }) {
  const { token, user } = useSession();
  const [chats, problem, reloadChats] = useLoad("/conversations", 15000);
  const current = chats?.find((c) => c.id === id) || (!id && chats?.[0]) || null;
  const [data, error, reload] = useLoad(current ? `/conversations/${current.id}/messages` : null, 4000);
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [older, setOlder] = useState([]);
  const [more, setMore] = useState(null);
  const act = useAction();
  const end = useRef(null), picker = useRef(null);
  const last = data?.messages.at(-1)?.id;
  useEffect(() => { end.current?.scrollTo(0, end.current.scrollHeight); }, [last, current?.id]);
  useEffect(() => { setText(""); setFile(null); setOlder([]); setMore(null); }, [current?.id]);
  const shown = data ? [...older.filter((m) => !data.messages.some((x) => x.id === m.id)), ...data.messages] : [];
  const earlier = () => act.run(async () => { const d = await request(`/conversations/${current.id}/messages?before=${encodeURIComponent(shown[0].created_at)}`, { token }); setOlder([...d.messages, ...older]); setMore(d.more); });
  const send = (event) => {
    event.preventDefault();
    act.run(async () => {
      const form = new FormData();
      form.append("text", text);
      if (file) form.append("file", file);
      await request(`/conversations/${current.id}/messages`, { token, form });
      setText(""); setFile(null); picker.current.value = "";
      await reload(); reloadChats();
    });
  };
  if (!chats) return <Card><Problem text={problem} retry={reloadChats} />{!problem && <Loading />}</Card>;
  if (!chats.length) return <Card><Empty icon="chat" title="No conversations yet">A conversation opens when a doctor accepts a baby's request.</Empty></Card>;
  return <div className="chat">
    <div className="chat-list">{chats.map((c) => <button key={c.id} className={current?.id === c.id ? "on" : ""} onClick={() => go(`messages/${c.id}`)}><BabyAvatar id={c.baby_id} name={c.baby_name} size={38} /><span><strong>{c.with}{c.unread && current?.id !== c.id ? <span className="count">{c.unread}</span> : null}</strong><span>About {c.baby_name}{c.open ? "" : " (closed)"}</span></span></button>)}</div>
    {!current ? <Card><Empty title="Conversation not found" /></Card> : <Card className="chat-box" title={<span className="person small"><BabyAvatar id={current.baby_id} name={current.baby_name} /><span>{current.with}<small>About {current.baby_name}</small></span></span>}>
      <Problem text={error} />
      <div className="chat-log" ref={end} aria-live="polite">
        {data && !data.messages.length && <p className="muted">No messages yet. Say hello.</p>}
        {!data && !error && <Loading />}{(more ?? data?.more) && <button className="text-action" disabled={act.busy} onClick={earlier}>Load earlier messages</button>}
        {shown.map((m) => <div key={m.id} className={`bubble ${m.sender_id === user.id ? "mine" : ""}`}>
          {m.text && <p>{m.text}</p>}
          {m.report_id && <button className="secondary-button" onClick={() => go(`reports/${m.report_id}`)}>Open report</button>}
          {m.attachment && <button className="secondary-button" onClick={() => act.run(() => download(`/messages/${m.id}/file`, token, m.attachment.filename))}>Download {m.attachment.filename}</button>}
          <small>{at(m.created_at)}{m.sender_id === user.id ? (m.read ? " · Read" : " · Sent") : ""}</small></div>)}
      </div>
      {current.open ? <form className="chat-form" onSubmit={send}>
        <textarea aria-label="Message" rows={2} maxLength={4000} value={text} placeholder="Write a message" onChange={(e) => setText(e.target.value)} />
        <div className="button-row"><input ref={picker} type="file" aria-label="Attach a PDF or picture" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setFile(e.target.files[0] || null)} />
          <button className="primary-button compact" disabled={act.busy || (!text.trim() && !file)}>{act.busy ? "Sending…" : "Send"}</button></div>
      </form> : <p className="muted">This conversation is closed. You can still read it.</p>}
    </Card>}
  </div>;
}

export const KIND = { clinic: "Clinic visit", video: "Video consultation", eeg: "EEG recording", follow_up: "Follow-up" };
export const STATUS = { requested: ["Pending", "warn"], scheduled: ["Confirmed", "good"], declined: ["Declined", "bad"], cancelled: ["Cancelled", ""], completed: ["Completed", "good"] };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const time = (v) => new Date(v).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function Hours() {
  const { token } = useSession();
  const { toast } = useFeedback();
  const [data, error, reload] = useLoad("/availability");
  const [hours, setHours] = useState(null);
  const act = useAction();
  useEffect(() => { if (data) setHours(data.hours); }, [data]);
  const change = (i, k, v) => setHours(hours.map((h, j) => (j === i ? { ...h, [k]: v } : h)));
  return <Card title="Your availability" note={`Parents can book only inside these weekly hours. Without any hours, they can ask for any time. Times are for ${data?.timezone || "your clinic"}.`}><Problem text={error || act.error} retry={error ? reload : undefined} />
    {!hours ? <Loading /> : <>{DAYS.map((name, d) => <div className="hours" key={name}><strong>{name}</strong><div>{hours.map((h, i) => h.weekday === d && <span key={i}><input type="time" aria-label={`${name} from`} value={h.start} onChange={(e) => change(i, "start", e.target.value)} /> to <input type="time" aria-label={`${name} until`} value={h.end} onChange={(e) => change(i, "end", e.target.value)} /><button className="icon-button" aria-label={`Remove this ${name} period`} onClick={() => setHours(hours.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button></span>)}
      <button className="text-action" onClick={() => setHours([...hours, { weekday: d, start: "10:00", end: "13:00" }])}>Add hours</button></div></div>)}
      <button className="primary-button compact" disabled={act.busy} onClick={() => (hours.some((h) => !h.start || !h.end) ? toast("Fill in every time first.", "bad") : act.run(async () => { await request("/availability", { token, method: "PUT", json: { hours } }); reload(); }, "Availability saved."))}>Save availability</button></>}</Card>;
}

function Booking({ usable, onDone }) {
  const { token, user, babyId } = useSession();
  const doctor = user.role === "doctor";
  const [baby, setBaby] = useState(usable.some((b) => b.id === babyId) ? babyId : usable[0].id);
  const [date, setDate] = useState(""), [minutes, setMinutes] = useState("30"), [slot, setSlot] = useState("");
  const [free, error] = useLoad(!doctor && date ? `/babies/${baby}/slots?day=${date}&minutes=${minutes}` : null);
  useEffect(() => { setSlot(""); }, [baby, date, minutes]);
  const send = async (v) => {
    const starts = v.slot || new Date(`${v.date}T${v.time}`).toISOString();
    if (new Date(starts) < new Date()) throw Object.assign(new Error("Choose a time in the future."), { fields: { time: "Choose a time in the future." } });
    try { await request("/appointments", { token, json: { baby_id: baby, kind: v.kind, minutes: Number(minutes), starts_at: starts, note: v.note || "" } }); } catch (e) { if (e.fields?.starts_at) e.fields.time = e.fields.slot = e.fields.starts_at; throw e; }
    setDate(""); onDone();
  };
  return <Form reset submit={doctor ? "Book appointment" : "Send request"} success={doctor ? "Appointment booked. The parent has been told." : "Request sent. Your doctor will confirm it."} onSubmit={send}><div className="form-grid">
    <Field label="Baby"><select name="baby_id" required value={baby} onChange={(e) => setBaby(e.target.value)}>{usable.map((b) => <option key={b.id} value={b.id}>{b.full_name}{doctor ? "" : `, with ${b.link.doctor_name}`}</option>)}</select></Field>
    <Field label="Type"><select name="kind" required defaultValue="video">{Object.entries(KIND).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
    <Field label="Appointment date"><input type="date" name="date" required min={today()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
    <Field label="Length"><select name="minutes" required value={minutes} onChange={(e) => setMinutes(e.target.value)}>{[15, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
    {free?.uses_hours ? <Field label="Appointment time" name="slot" wide required>{() => (!free.slots.length ? <p className="muted">No free times on this day. Your doctor sees patients on {free.weekdays.map((d) => DAYS[d]).join(", ")}.</p> : <div className="slots" role="radiogroup" aria-label="Free times">{free.slots.map((t) => <label key={t} className={slot === t ? "on" : ""}><input type="radio" name="slot" value={t} required data-empty="Choose one of the free times." checked={slot === t} onChange={() => setSlot(t)} />{time(t)}</label>)}</div>)}</Field>
      : <Field label="Appointment time"><input type="time" name="time" required /></Field>}
    <Field label="Note" wide><input name="note" maxLength={600} /></Field></div><Problem text={error} />
    <p className="muted">Video calls can be joined from 15 minutes before the start. Both of you get a reminder a day and an hour before.</p></Form>;
}

export function Appointments() {
  const { token, user, babies, babyId } = useSession();
  const { confirm } = useFeedback();
  const doctor = user.role === "doctor";
  const [all, error, reload] = useLoad("/appointments", 15000);
  const [call, setCall] = useState(null);
  const [filter, setFilter] = useState("");
  const act = useAction();
  const usable = (babies || []).filter((b) => b.link?.status === "active" && b.parent_id);
  const change = async (a, status, text) => {
    if (["cancelled", "declined"].includes(status) && !await confirm({ title: status === "cancelled" ? "Cancel this appointment?" : "Decline this request?", text: `${KIND[a.kind]} for ${a.baby_name}, ${at(a.starts_at)}. The other person will be told.`, action: status === "cancelled" ? "Cancel appointment" : "Decline", danger: true })) return;
    act.run(async () => { await request(`/appointments/${a.id}/status`, { token, json: { status } }); reload(); }, text);
  };
  if (call) return <VideoCall appointment={call} onClose={() => { setCall(null); reload(); }} />;
  const rows = all?.filter((a) => doctor || !babyId || a.baby_id === babyId);
  const item = (a) => <div className="row" key={a.id}><BabyAvatar id={a.baby_id} name={a.baby_name} />
    <div><strong>{KIND[a.kind]}, {a.baby_name}</strong><span>{at(a.starts_at)}, with {doctor ? a.parent_name : a.doctor_name}</span>{a.note && <span>{a.note}</span>}{a.status_note && <span>{a.status_note}</span>}
      {a.calls.length > 0 && <small>{a.calls.filter((c) => c.ended_at).map((c) => `Call on ${at(c.started_at)}, ${Math.max(1, Math.round((new Date(c.ended_at) - new Date(c.started_at)) / 60000))} min`).join("; ")}</small>}</div>
    <Badge tone={STATUS[a.status][1]}>{STATUS[a.status][0]}</Badge>
    <div className="button-row">{a.can_join && <button className="primary-button compact" onClick={() => setCall(a)}>Join video call</button>}
      {doctor && a.status === "requested" && <><button className="primary-button compact" disabled={act.busy} onClick={() => change(a, "scheduled", "Appointment confirmed.")}>Confirm</button><button className="secondary-button" disabled={act.busy} onClick={() => change(a, "declined", "Request declined.")}>Decline</button></>}
      {doctor && a.status === "scheduled" && <button className="secondary-button" disabled={act.busy} onClick={() => change(a, "completed", "Marked as completed.")}>Mark completed</button>}
      {(a.status === "scheduled" || (!doctor && a.status === "requested")) && <button className="secondary-button" disabled={act.busy} onClick={() => change(a, "cancelled", "Appointment cancelled.")}>Cancel</button>}</div></div>;
  const open = (rows || []).filter((a) => ["requested", "scheduled"].includes(a.status)).reverse();
  const past = (rows || []).filter((a) => !["requested", "scheduled"].includes(a.status) && (!filter || a.status === filter));
  return <>{!doctor && <BabyPicker />}<Problem text={error} retry={reload} />
    <Card title="Coming up">{!rows ? <Loading /> : !open.length ? <Empty icon="calendar" title="No upcoming appointments" /> : <div className="rows">{open.map(item)}</div>}</Card>
    <Card title={doctor ? "Book an appointment" : "Ask for an appointment"} note={doctor ? "The parent is told at once." : "Your doctor confirms or declines the request."}>{!babies ? <Loading /> : !usable.length ? <Empty icon="users" title={doctor ? "No linked parents yet" : "Connect with a doctor first"}><button className="secondary-button" onClick={() => go(doctor ? "patients" : "babies")}>{doctor ? "Go to patients" : "Go to My Babies"}</button></Empty> : <Booking usable={usable} onDone={reload} />}</Card>
    {doctor && <Hours />}
    <Card title="History" action={<label className="filter">Show <select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All</option>{["completed", "cancelled", "declined"].map((k) => <option key={k} value={k}>{STATUS[k][0]}</option>)}</select></label>}>{!rows ? <Loading /> : !past.length ? <p className="muted">Nothing to show.</p> : <Listing rows={past} text={(a) => `${a.baby_name} ${KIND[a.kind]}`} label="Search history">{(shown) => <div className="rows">{shown.map(item)}</div>}</Listing>}</Card></>;
}

export function Notifications() {
  const { token } = useSession();
  const [notes, error, reload] = useLoad("/notifications", 15000);
  const [only, setOnly] = useState("");
  const act = useAction();
  const open = (n) => { request(`/notifications/read?notification_id=${n.id}`, { token, method: "POST" }).catch(() => {}); if (n.link) go(n.link); else reload(); };
  const rows = (notes?.items || []).filter((n) => !only || (only === "unread" ? !n.read_at : n.priority === "urgent"));
  return <Card title="Notification history" action={<div className="button-row"><label className="filter">Show <select value={only} onChange={(e) => setOnly(e.target.value)}><option value="">All</option><option value="unread">Unread</option><option value="urgent">Urgent</option></select></label>{notes?.unread > 0 && <button className="secondary-button" disabled={act.busy} onClick={() => act.run(async () => { await request("/notifications/read", { token, method: "POST" }); reload(); }, "All marked as read.")}>Mark all as read</button>}</div>}><Problem text={error} retry={reload} />
    {!notes ? <Loading /> : !rows.length ? <Empty icon="bell" title="Nothing here" /> : <Listing rows={rows} size={12} text={(n) => `${n.title} ${n.body}`} label="Search notifications">{(shown) => shown.map((n) => <Note key={n.id} n={n} onOpen={open} />)}</Listing>}</Card>;
}

/** One report, as the reader sees it. */
export function ReportBody({ report }) {
  return <>
    <dl className="facts"><dt>Baby</dt><dd>{report.baby_name} ({report.patient_id})</dd>{report.facts.recording.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
    {Object.entries(report.section_titles).map(([k, title]) => <div key={k} className="report-section"><h3>{title}</h3><p>{report.sections[k] || "Not filled in."}</p>{k === "frequency" && <BandTable rows={report.facts.bands} />}</div>)}
    {report.signature && <p className="muted">Approved by {report.signature.name}, registration number {report.signature.registration_number}, on {at(report.approved_at)}.</p>}</>;
}
export function BandTable({ rows }) {
  if (!rows?.length) return null;
  return <div className="table-wrap"><table><thead><tr><th>Band</th><th>Range</th><th>Power (µV²)</th><th>Amplitude, RMS (µV)</th><th>Share</th></tr></thead><tbody>{rows.map((r) => <tr key={r.band}><td>{r.band}</td><td>{r.range}</td><td>{r.power_uv2.toFixed(1)}</td><td>{r.rms_uv.toFixed(1)}</td><td>{(100 * r.share).toFixed(0)}%</td></tr>)}</tbody></table></div>;
}

const RX = { draft: ["Draft", "warn"], issued: ["Active", "good"], replaced: ["Replaced", ""], cancelled: ["Cancelled", "bad"] };
export function Prescription({ rx, children }) {
  const { token } = useSession();
  const act = useAction();
  return <div className="record"><div className="section-heading"><div className="person small"><BabyAvatar id={rx.baby_id} name={rx.baby_name} /><div><h3>{rx.baby_name}, {rx.rx_no}</h3><p>{rx.doctor_name}, {at(rx.issued_at || rx.created_at)}</p></div></div><Badge tone={RX[rx.status][1]}>{RX[rx.status][0]}</Badge></div>
    {["cancelled", "replaced"].includes(rx.status) && <div className="message">Do not follow this prescription. {rx.stop_reason}</div>}
    <div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Dose</th><th>Route</th><th>How often</th><th>For how long</th><th>Instructions</th></tr></thead><tbody>{rx.items.map((m, i) => <tr key={i}>{["medicine", "dosage", "route", "frequency", "duration", "instructions"].map((k) => <td key={k} className="wrap">{m[k] || "–"}</td>)}</tr>)}</tbody></table></div>
    {rx.precautions && <p><strong>Precautions:</strong> {rx.precautions}</p>}{rx.follow_up_date && <p><strong>Follow-up:</strong> {new Date(`${rx.follow_up_date}T12:00`).toLocaleDateString([], { dateStyle: "medium" })}</p>}
    <p className="muted">{rx.status === "draft" ? "Only you can see this draft." : rx.received_at ? `Parent confirmed receipt on ${at(rx.received_at)}.` : "The parent has not confirmed receipt yet."}</p>
    <Problem text={act.error} />
    <div className="button-row">{rx.status === "issued" && <button className="secondary-button" onClick={() => act.run(() => download(`/prescriptions/${rx.id}/pdf`, token, `${rx.rx_no}.pdf`))}>Download PDF</button>}{children}</div></div>;
}

/** Typed name plus a tick, required before a report or prescription becomes final. */
export function Sign({ what, onSign }) {
  const { user } = useSession();
  return <Form className="sign" submit={`Approve and send ${what}`} onSubmit={(v) => onSign({ signature: v.signature, confirm: v.confirm === "on" })} check={(v) => (v.signature && v.signature.trim().toLowerCase() !== user.name.trim().toLowerCase() ? { signature: `Type your name exactly as on your account: ${user.name}` } : {})}>
    <Tick name="confirm" required empty={`Confirm that you have reviewed this ${what}.`}>I have reviewed this {what} and approve it.</Tick>
    <Field label="Type your full name to sign" hint={user.name}><input name="signature" required autoComplete="off" data-label="your full name" /></Field></Form>;
}
