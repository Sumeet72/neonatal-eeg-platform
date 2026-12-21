import React, { useState } from "react";
import { clock, download, request } from "../api";
import { KIND, STATUS } from "./Shared";
import { Avatar, Badge, Card, Empty, Field, Form, Listing, Loading, Phone, Problem, Tick, at, day, go, today, useAction, useFeedback, useLoad, useSession } from "./ui";

const NUMBERS = ["gestational_age_weeks", "gestational_age_days", "birth_weight_kg", "birth_length_cm", "head_circumference_cm"];
const choose = (options) => options.map((o) => <option key={o}>{o}</option>);

/** Add or edit a baby. A doctor may leave more fields empty than a parent. */
export function BabyForm({ baby, onSaved, onCancel }) {
  const { token, user, refreshBabies } = useSession();
  const must = user.role === "parent";
  const pick = (name, label, options, required, empty) => <Field label={label}><select name={name} required={required} defaultValue={baby?.[name] || ""} data-empty={empty}><option value="">Select</option>{choose(options)}</select></Field>;
  const num = (name, label, min, max) => <Field label={label}><input name={name} type="number" min={min} max={max} step="any" defaultValue={baby?.[name] ?? ""} /></Field>;
  const area = (name, label) => <Field label={label} wide><textarea name={name} rows={2} maxLength={1000} defaultValue={baby?.[name]} /></Field>;
  const save = async (v) => {
    NUMBERS.forEach((k) => { if (k in v) v[k] = Number(v[k]); });
    const saved = await request(baby ? `/babies/${baby.id}` : "/babies", { token, json: v, method: baby ? "PUT" : "POST" });
    await refreshBabies(); onSaved(saved);
  };
  return <Card title={baby ? `Edit ${baby.full_name}` : "Add a baby"} note="The circle with the first letter is made automatically. No photo is needed.">
    <Form onSubmit={save} submit={baby ? "Save changes" : "Add baby"} success={baby ? "Changes saved." : "Baby added."} actions={<button type="button" className="secondary-button" onClick={onCancel}>Cancel</button>}>
      <fieldset><legend>Basic details</legend><div className="form-grid">
        <Field label="Baby name"><input name="full_name" required maxLength={120} defaultValue={baby?.full_name} data-label="the baby's name" /></Field>
        <Field label="Date of birth"><input name="date_of_birth" type="date" required={must} max={today()} defaultValue={baby?.date_of_birth} /></Field>
        {pick("sex", "Gender", ["Female", "Male", "Intersex", "Prefer not to say"], must, "Choose the gender, or \"Prefer not to say\".")}
        {pick("parent_relationship", "Your relationship to the baby", ["Mother", "Father", "Guardian", "Other caregiver"], must, "Choose your relationship to the baby.")}
        {pick("blood_group", "Blood group", ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])}</div></fieldset>
      <fieldset><legend>Birth</legend><div className="form-grid">{num("gestational_age_weeks", "Weeks of pregnancy at birth", 20, 45)}{num("gestational_age_days", "Extra days", 0, 6)}{num("birth_weight_kg", "Birth weight in kg", 0.2, 8)}{num("birth_length_cm", "Length in cm", 15, 70)}{num("head_circumference_cm", "Head circumference in cm", 10, 60)}{pick("birth_type", "Birth type", ["Vaginal delivery", "Caesarean section", "Assisted delivery"])}{pick("birth_status", "After birth", ["Stayed with mother", "Special care nursery", "NICU admission"])}</div></fieldset>
      <fieldset><legend>Hospital and emergency contact</legend><div className="form-grid"><Field label="Hospital"><input name="hospital_name" maxLength={160} defaultValue={baby?.hospital_name} /></Field><Field label="Unit"><input name="hospital_unit" maxLength={80} defaultValue={baby?.hospital_unit} /></Field><Field label="Emergency contact name"><input name="emergency_contact_name" maxLength={120} defaultValue={baby?.emergency_contact_name} /></Field><Phone label="Emergency contact phone" name="emergency_contact_phone" initial={baby?.emergency_contact_phone} /></div></fieldset>
      <fieldset><legend>Health information</legend><div className="form-grid">{area("allergies", "Known allergies")}{area("current_medications", "Current medicines")}{area("medical_history", "Medical history")}{area("pregnancy_birth_notes", "Pregnancy or birth notes")}</div></fieldset>
    </Form></Card>;
}

function NoteForm({ id, onSaved }) {
  const { token } = useSession();
  return <Form reset className="inset" submit="Save note" success="Care note saved." onSubmit={async (v) => { await request(`/babies/${id}/notes`, { token, json: { ...v, shared: v.shared === "on" } }); onSaved(); }}>
    <Field label="Care note"><textarea name="text" required minLength={3} maxLength={3000} rows={3} /></Field>
    <div className="form-grid"><Field label="Follow-up date"><input type="date" name="follow_up_date" min={today()} /></Field></div>
    <Tick name="shared">Share this note with the parent. Leave it empty to keep the note private.</Tick></Form>;
}

const TABS = [["details", "Details"], ["eeg", "EEG recordings"], ["reports", "Reports"], ["care", "Care notes and follow-up"], ["prescriptions", "Prescriptions"]];
/** One baby's separate record, the same page for the parent and the assigned doctor. */
export function BabyRecord({ id, actions, extra }) {
  const { token, user, babies } = useSession();
  const doctor = user.role === "doctor";
  const [history, error, reload] = useLoad(`/babies/${id}/history`, 30000);
  const [docs] = useLoad("/documents");
  const [tab, setTab] = useState("details");
  const act = useAction();
  const b = babies?.find((x) => x.id === id);
  if (!b) return <Card>{babies ? <Empty icon="baby" title="Baby not found"><button className="secondary-button" onClick={() => go(doctor ? "patients" : "babies")}>Back to the list</button></Empty> : <Loading />}</Card>;
  const facts = [["Date of birth", day(b.date_of_birth)], ["Gender", b.sex], ["Parent", b.parent_name && `${b.parent_name}${b.parent_relationship ? `, ${b.parent_relationship.toLowerCase()}` : ""}`], ["Doctor", b.link?.status === "active" ? b.link.doctor_name : b.link ? `Waiting for ${b.link.doctor_name}` : "Not connected"], ["Blood group", b.blood_group], ["Gestational age at birth", b.gestational_age_weeks && `${b.gestational_age_weeks} weeks ${b.gestational_age_days || 0} days`], ["Birth weight", b.birth_weight_kg && `${b.birth_weight_kg} kg`], ["Length", b.birth_length_cm && `${b.birth_length_cm} cm`], ["Head circumference", b.head_circumference_cm && `${b.head_circumference_cm} cm`], ["Birth type", b.birth_type], ["After birth", b.birth_status], ["Hospital", [b.hospital_name, b.hospital_unit].filter(Boolean).join(", ")], ["Emergency contact", [b.emergency_contact_name, b.emergency_contact_phone].filter(Boolean).join(", ")], ["Allergies", b.allergies], ["Current medicines", b.current_medications], ["Medical history", b.medical_history], ["Pregnancy and birth", b.pregnancy_birth_notes]];
  const own = (docs || []).filter((d) => d.baby_id === id);
  const rows = (list, empty, show) => (!history ? <Loading /> : !list.length ? <Empty icon="file" title={empty} /> : <Listing rows={list} text={(r) => JSON.stringify(r)}>{(shown) => <div className="rows">{shown.map(show)}</div>}</Listing>);
  return <><Problem text={error} retry={reload} />
    <Card className="record-head"><div className="person"><Avatar name={b.full_name} sex={b.sex} size={72} /><div><h2>{b.full_name}</h2><p className="muted">Patient ID {b.patient_id}. Born {day(b.date_of_birth)}.</p><p className="muted">Entered by the {b.entered_by}, not checked against hospital records.</p></div></div><div className="button-row">{actions?.(b)}</div></Card>
    <div className="tabs" role="tablist">{TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>)}</div>
    {tab === "details" && <>{extra?.(b)}<Card title="Birth details and medical history"><dl className="facts">{facts.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v || "Not given"}</dd></React.Fragment>)}</dl></Card>
      {own.length > 0 && <Card title="Documents from the parent"><div className="rows">{own.map((d) => <div className="row" key={d.id}><div><strong>{d.title}</strong><span>{at(d.created_at)}</span></div><button className="secondary-button" onClick={() => act.run(() => download(`/documents/${d.id}/download`, token, d.filename))}>Download</button></div>)}</div></Card>}</>}
    {tab === "eeg" && <Card title="EEG recording history" action={doctor && <button className="primary-button compact" onClick={() => go(`upload/${id}`)}>Upload EEG</button>}>{rows(history?.recordings || [], "No EEG recordings yet", (r) => <div className="row" key={r.id}><div><strong>{r.filename}</strong><span>{clock(r.duration_seconds)} long, added {at(r.created_at)}</span></div>{doctor && <button className="secondary-button" onClick={() => go(`recordings/${r.id}`)}>Open</button>}</div>)}</Card>}
    {tab === "reports" && <Card title="Report history">{rows(history?.reports || [], "No reports yet", (r) => <div className="row" key={r.id}><div><strong>{r.report_no}, version {r.version}</strong><span>{r.doctor_name}, {at(r.approved_at || r.created_at)}</span></div><Badge tone={{ approved: "good", draft: "warn" }[r.status]}>{{ approved: "Approved", draft: "Draft", superseded: "Older version" }[r.status]}</Badge><button className="secondary-button" onClick={() => go(`reports/${r.id}`)}>Open</button></div>)}</Card>}
    {tab === "care" && <><Card title="Care notes" note={doctor ? "Private notes are visible only to the assigned doctor." : "Notes your doctor has shared with you."}>{rows(history?.notes || [], "No care notes yet", (n) => <div className="row" key={n.id}><div><strong>{n.doctor_name}, {at(n.created_at)}</strong><p className="keep-lines">{n.text}</p>{n.follow_up_date && <span>Follow-up: {day(n.follow_up_date)}</span>}</div>{doctor && <Badge tone={n.shared ? "good" : ""}>{n.shared ? "Shared" : "Private"}</Badge>}</div>)}{doctor && <NoteForm id={id} onSaved={reload} />}</Card>
      <Card title="Follow-up and appointment history">{rows(history?.appointments || [], "No appointments yet", (a) => <div className="row" key={a.id}><div><strong>{KIND[a.kind]}</strong><span>{at(a.starts_at)}, {a.doctor_name}</span></div><Badge tone={STATUS[a.status][1]}>{STATUS[a.status][0]}</Badge></div>)}</Card></>}
    {tab === "prescriptions" && <Card title="Prescription history">{rows(history?.prescriptions || [], "No prescriptions yet", (r) => <div className="row" key={r.id}><div><strong>{r.rx_no}</strong><span>{r.doctor_name}, {at(r.issued_at || r.created_at)}</span></div><Badge tone={{ issued: "good", draft: "warn", cancelled: "bad" }[r.status]}>{{ issued: "Active", draft: "Draft", cancelled: "Cancelled", replaced: "Replaced" }[r.status]}</Badge><button className="secondary-button" onClick={() => go(doctor ? "care/prescriptions" : "prescriptions")}>Open</button></div>)}</Card>}</>;
}

/** Lets a parent with several babies look at one of them everywhere. */
export function BabyPicker() {
  const { babies, babyId, pickBaby } = useSession();
  if (!babies || babies.length < 2) return null;
  return <div className="picker" role="group" aria-label="Show information for">{[{ id: "", full_name: "All babies" }, ...babies].map((b) => <button key={b.id} aria-pressed={babyId === b.id} className={babyId === b.id ? "on" : ""} onClick={() => pickBaby(b.id)}>{b.id && <Avatar name={b.full_name} sex={b.sex} size={26} />}{b.full_name}</button>)}</div>;
}
