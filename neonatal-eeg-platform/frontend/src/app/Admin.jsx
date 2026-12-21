import React from "react";
import { request } from "../api";
import About from "../research/About";
import Performance from "../research/Performance";
import Shell from "./Shell";
import { Notifications } from "./Shared";
import { Badge, Card, Listing, Loading, Problem, at, useAction, useFeedback, useLoad, useSession } from "./ui";

const STATUS = { active: ["Active", "good"], disabled: ["Disabled", "bad"], pending_email: ["Email not confirmed", ""], pending_approval: ["Waiting for approval", "warn"] };
const NAMES = { babies: "Babies", eegRecordings: "Recordings", reports: "Reports", prescriptions: "Prescriptions", appointments: "Appointments" };

function Accounts({ onlyDoctors }) {
  const { token } = useSession();
  const [data, error, reload] = useLoad("/admin/overview", 15000);
  const act = useAction();
  const { confirm } = useFeedback();
  const set = async (u, status) => { if (await confirm(status === "active" ? { title: `Open ${u.name}'s account?`, text: u.doctor ? `Confirm that you have checked registration number ${u.doctor.registration_number} with the medical council.` : "The person can sign in again.", action: "Yes, open the account" } : { title: `Disable ${u.name}'s account?`, text: "They are signed out at once and cannot sign in.", action: "Disable account", danger: true })) act.run(async () => { await request(`/admin/users/${u.id}/status`, { token, json: { status } }); reload(); }, "Account updated."); };
  const rows = (data?.users || []).filter((u) => !onlyDoctors || u.role === "doctor");
  return <><Problem text={error} retry={reload} />
    {!onlyDoctors && data && <div className="tiles">{Object.entries(data.counts).map(([k, v]) => <div key={k}><span>{NAMES[k]}</span><strong>{v}</strong></div>)}</div>}
    <Card title={onlyDoctors ? "Doctors" : "Accounts"} note={onlyDoctors ? "Check the registration with the medical council before approving." : "Administrators cannot open medical records."}>{!data ? <Loading /> : !rows.length ? <p className="muted">None yet.</p> : <Listing rows={rows} size={10} text={(u) => `${u.name} ${u.email} ${u.role} ${u.doctor?.registration_number || ""}`} label="Search accounts">{(shown) => <div className="rows">{shown.map((u) => <div className="row" key={u.id}><div><strong>{u.name}</strong><span>{u.email}, {u.role}, joined {at(u.created_at)}</span>{u.doctor && <span>Registration {u.doctor.registration_number}. {[u.doctor.qualification, u.doctor.specialty, u.doctor.clinic_name].filter(Boolean).join(", ")}</span>}</div><Badge tone={STATUS[u.status][1]}>{STATUS[u.status][0]}</Badge>
      {u.role !== "admin" && u.status !== "pending_email" && (u.status === "active" ? <button className="secondary-button" disabled={act.busy} onClick={() => set(u, "disabled")}>Disable</button> : <button className="primary-button compact" disabled={act.busy} onClick={() => set(u, "active")}>{u.status === "disabled" ? "Enable" : "Approve"}</button>)}</div>)}</div>}</Listing>}</Card></>;
}

function Log({ path, title, note, columns }) {
  const [rows, error] = useLoad(path);
  return <Card title={title} note={note}><Problem text={error} />{!rows ? <Loading lines={6} /> : <Listing rows={rows} size={20} text={(r) => JSON.stringify(r)}>{(shown) => <div className="table-wrap"><table><thead><tr>{columns.map(([, t]) => <th key={t}>{t}</th>)}</tr></thead><tbody>{shown.map((r) => <tr key={r.id}>{columns.map(([k]) => <td key={k}>{k === "created_at" ? at(r[k]) : String(r[k] ?? "").replaceAll("_", " ")}</td>)}</tr>)}</tbody></table></div>}</Listing>}</Card>;
}

const PAGES = [["accounts", "Accounts", "users"], ["doctors", "Doctor Approval", "shield"], ["research", "Research Dashboard", "chart"], ["audit", "Activity Log", "clock"], ["email", "Email Log", "mail"], ["notifications", "Notifications", "bell"], ["about", "About & Research", "info"]];
const LOG = [["created_at", "Time"], ["user_name", "Person"], ["role", "Role"], ["action", "Action"], ["entity", "Record"], ["entity_id", "Record ID"], ["detail", "Detail"]];
export default function Admin({ path }) {
  const page = path.split("/")[0], found = PAGES.find(([k]) => k === page) || PAGES[0];
  const view = { doctors: <Accounts onlyDoctors />, research: <Performance />, about: <About />, notifications: <Notifications />, audit: <Log key="a" path="/admin/audit?limit=1000" title="Who did what" note="It never holds medical text." columns={LOG} />, email: <Log key="e" path="/admin/deliveries" title="Emails" columns={[["created_at", "Time"], ["to", "To"], ["kind", "Type"], ["status", "Result"]]} /> }[page] || <Accounts />;
  return <Shell pages={PAGES} home="accounts" title={found[1]}>{view}</Shell>;
}
