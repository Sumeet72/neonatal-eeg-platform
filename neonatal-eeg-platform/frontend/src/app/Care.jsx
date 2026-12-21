import React, { useState } from "react";
import { request } from "../api";
import { Prescription, Sign } from "./Shared";
import { BabyAvatar, Badge, Card, Empty, Field, Form, Listing, at, day, go, today, useAction, useFeedback, useLoad, useSession } from "./ui";

const MAIL = { sent: "Email sent", failed: "Email failed", not_configured: "Email is not set up", sending: "Email is being sent", not_requested: "No email" };
const KINDS = { medication: "Medicine from a prescription", follow_up: "Follow-up visit", eeg: "EEG appointment", assessment: "Assessment", consultation: "Consultation" };
const EMPTY = { medicine: "", dosage: "", route: "", frequency: "", duration: "", instructions: "" };
const MEDICINE = [["medicine", "Medicine"], ["dosage", "Dose"], ["route", "Route"], ["frequency", "How often"], ["duration", "For how long"], ["instructions", "Instructions"]];

export default function Care({ first }) {
  const { token } = useSession();
  const [tab, setTab] = useState(["prescriptions", "reminders"].includes(first) ? first : "alerts");
  const { babies } = useSession();
  const { confirm, toast } = useFeedback();
  const [alerts, , reloadAlerts] = useLoad("/alerts", 15000);
  const [rxs, , reloadRx] = useLoad("/prescriptions", 15000);
  const [reminders, , reloadReminders] = useLoad("/reminders", 15000);
  const [items, setItems] = useState([{ ...EMPTY }]);
  const [replaces, setReplaces] = useState(null);
  const [signing, setSigning] = useState("");
  const [kind, setKind] = useState("medication");
  const act = useAction();
  const usable = (babies || []).filter((b) => b.parent_id);
  const baby = replaces ? usable.filter((b) => b.id === replaces.baby_id) : usable;
  const pickBaby = <Field label="Baby"><select name="baby_id" required>{baby.map((b) => <option key={b.id} value={b.id}>{b.full_name}</option>)}</select></Field>;
  const sendAlert = async (v) => {
    if (v.priority === "urgent" && !await confirm({ title: "Send this as an urgent alert?", text: "It is shown at the top of the parent's page until they confirm it. If it cannot wait, call the family as well.", action: "Send urgent alert", danger: true })) return false;
    await request("/alerts", { token, json: v }); reloadAlerts(); return true;
  };
  const draft = async (v) => { await request("/prescriptions", { token, json: { baby_id: v.baby_id, precautions: v.precautions || "", follow_up_date: v.follow_up_date || null, items, replaces: replaces?.id || null } }); setItems([{ ...EMPTY }]); setReplaces(null); reloadRx(); };
  const choices = (rxs || []).filter((r) => r.status === "issued").flatMap((r) => r.items.map((m, i) => ({ key: `${r.id}:${i}`, baby: r.baby_id, label: `${r.baby_name}: ${m.medicine}, ${m.dosage}, ${m.frequency} (${r.rx_no})` })));
  const addReminder = async (v) => {
    const json = { ...v, kind, times: v.times.split(",").map((t) => t.trim()).filter(Boolean) };
    if (kind === "medication") { const c = choices.find((x) => x.key === v.choice); const [rx, i] = v.choice.split(":"); Object.assign(json, { prescription_id: rx, item: Number(i), baby_id: c.baby }); }
    await request("/reminders", { token, json }); reloadReminders();
  };
  const order = (v) => (v.end_date && v.start_date && v.end_date < v.start_date ? { end_date: "The last day must be on or after the first day." } : {});
  const post = (path, json, then, text) => act.run(async () => { await request(path, { token, json, method: json ? undefined : "POST" }); then(); }, text);

  if (babies && !usable.length) return <Card><Empty icon="users" title="No linked parents yet">Alerts, prescriptions and reminders need a baby whose parent is linked to you.<br /><button className="primary-button compact" onClick={() => go("patients")}>Go to patients</button></Empty></Card>;
  return <>
    <div className="tabs" role="tablist">{[["alerts", "Alerts and recommendations"], ["prescriptions", "Prescriptions"], ["reminders", "Reminders"]].map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>)}</div>
    {tab === "alerts" && <>
      <Card title="Send to a parent" note="The parent sees it in the app at once. An email without medical details follows. If it cannot wait, call the family as well."><Form reset submit="Send" success="Sent to the parent." onSubmit={sendAlert}><div className="form-grid">{pickBaby}
        <Field label="Priority"><select name="priority" required defaultValue="normal"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></Field>
        <Field label="Reason" wide><input name="reason" required minLength={3} maxLength={200} placeholder="e.g. Please book an urgent follow-up" /></Field>
        <Field label="Instructions" wide><textarea name="instructions" required minLength={3} maxLength={3000} rows={3} /></Field></div></Form></Card>
      <Card title="Sent">{!alerts?.length ? <p className="muted">Nothing sent yet.</p> : <Listing rows={alerts} text={(a) => `${a.reason} ${a.baby_name}`} label="Search alerts">{(shown) => shown.map((a) => <div className="record" key={a.id}><div className="section-heading"><div className="person small"><BabyAvatar id={a.baby_id} name={a.baby_name} /><div><h3>{a.reason}</h3><p>{a.baby_name}, {at(a.created_at)}</p></div></div><Badge tone={{ urgent: "bad", important: "warn" }[a.priority]}>{a.priority}</Badge></div><p className="keep-lines">{a.instructions}</p>
        <div className="chips"><Badge tone="good">In the parent's account</Badge><Badge tone={a.email_status === "sent" ? "good" : "warn"}>{MAIL[a.email_status]}</Badge><Badge tone={a.viewed_at ? "good" : "warn"}>{a.viewed_at ? `Seen ${at(a.viewed_at)}` : "Not seen yet"}</Badge><Badge tone={a.acknowledged_at ? "good" : "warn"}>{a.acknowledged_at ? `Confirmed ${at(a.acknowledged_at)}` : "Not confirmed"}</Badge></div></div>)}</Listing>}</Card></>}
    {tab === "prescriptions" && <>
      <Card title={replaces ? `Replace ${replaces.rx_no}` : "New prescription"} note="The system does not check doses, allergies or interactions. Check them yourself before you issue it."><Form key={replaces?.id || "new"} submit="Save draft" success="Draft saved. Review and issue it below." onSubmit={draft} actions={<><button type="button" className="secondary-button" disabled={items.length > 11} onClick={() => setItems([...items, { ...EMPTY }])}>Add another medicine</button>{replaces && <button type="button" className="secondary-button" onClick={() => { setReplaces(null); setItems([{ ...EMPTY }]); }}>Cancel</button>}</>}><div className="form-grid">{pickBaby}<Field label="Follow-up date"><input type="date" name="follow_up_date" min={today()} /></Field></div>
        {items.map((m, i) => <fieldset key={i}><legend>Medicine {i + 1}</legend><div className="form-grid">{MEDICINE.map(([k, t]) => <Field key={k} label={t} wide={k === "instructions"}><input name={`${k}_${i}`} value={m[k]} required={k !== "instructions"} maxLength={k === "instructions" ? 1000 : 120} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></Field>)}</div>{items.length > 1 && <button type="button" className="text-action" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove this medicine</button>}</fieldset>)}
        <Field label="Precautions"><textarea name="precautions" rows={2} maxLength={2000} defaultValue={replaces?.precautions} /></Field>
</Form></Card>
      <Card title="All prescriptions">{!rxs?.length ? <p className="muted">None yet.</p> : <Listing rows={rxs} size={5} text={(r) => `${r.baby_name} ${r.rx_no} ${r.items.map((i) => i.medicine).join(" ")}`} label="Search prescriptions">{(shown) => shown.map((r) => <Prescription key={r.id} rx={r}>
        {r.status === "draft" && (signing === r.id ? <Sign what="prescription" busy={act.busy} onSign={async (b) => { await request(`/prescriptions/${r.id}/issue`, { token, json: b }); toast("Prescription sent to the parent."); setSigning(""); reloadRx(); }} /> : <button className="primary-button compact" onClick={() => setSigning(r.id)}>Review and issue</button>)}
        {r.status === "draft" && <button className="secondary-button" onClick={async () => { if (await confirm({ title: "Delete this draft?", text: `${r.rx_no} for ${r.baby_name}`, action: "Delete draft", danger: true })) act.run(async () => { await request(`/prescriptions/${r.id}`, { token, method: "DELETE" }); reloadRx(); }, "Draft deleted."); }}>Delete draft</button>}
        {r.status === "issued" && <><button className="secondary-button" onClick={() => { setReplaces(r); setItems(r.items.map((m) => ({ ...m }))); window.scrollTo(0, 0); }}>Change</button><button className="secondary-button" onClick={async () => { const reason = await confirm({ title: `Cancel ${r.rx_no}?`, text: "The parent is told at once, and its reminders stop.", input: "Reason, shown to the parent", action: "Cancel prescription", danger: true }); if (reason) post(`/prescriptions/${r.id}/cancel`, { reason }, reloadRx, "Prescription cancelled."); }}>Cancel prescription</button></>}</Prescription>)}</Listing>}</Card></>}
    {tab === "reminders" && <>
      <Card title="New reminder" note="A medicine reminder copies its wording from an issued prescription. You set the times."><Form reset submit="Set reminder" success="Reminder set." check={order} onSubmit={addReminder} disabled={kind === "medication" && !choices.length}><div className="form-grid">
        <Field label="Type" required><select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        {kind === "medication" ? <Field label="Medicine"><select name="choice" required>{choices.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></Field> : <>{pickBaby}<Field label="Title"><input name="title" required minLength={3} maxLength={160} /></Field><Field label="Note"><input name="note" maxLength={600} /></Field></>}
        <Field label="First day"><input type="date" name="start_date" required min={today()} defaultValue={today()} /></Field><Field label="Last day"><input type="date" name="end_date" required min={today()} defaultValue={today()} /></Field>
        <Field label="Times each day" hint="24-hour times, separated by commas"><input name="times" required pattern="\s*([01][0-9]|2[0-3]):[0-5][0-9](\s*,\s*([01][0-9]|2[0-3]):[0-5][0-9])*\s*" placeholder="08:00, 20:00" data-format="Use 24-hour times separated by commas, for example 08:00, 20:00." /></Field></div>
        {kind === "medication" && !choices.length && <p className="muted">Issue a prescription first. Medicine reminders come only from issued prescriptions.</p>}</Form></Card>
      <Card title="Reminders">{!reminders?.length ? <p className="muted">None yet.</p> : <div className="rows">{reminders.map((r) => <div className="row" key={r.id}><BabyAvatar id={r.baby_id} name={r.baby_name} /><div><strong>{r.title}</strong><span>{r.baby_name}, {r.times.join(", ")}, {day(r.start_date)} to {day(r.end_date)}</span><span>{r.events.filter((e) => e.done_at).length} of {r.events.length} recent reminders marked as done</span></div><Badge tone={r.active ? "good" : ""}>{r.active ? "Active" : "Stopped"}</Badge>{r.active && <button className="secondary-button" onClick={() => post(`/reminders/${r.id}/stop`, null, reloadReminders, "Reminder stopped.")}>Stop</button>}</div>)}</div>}</Card></>}</>;
}
