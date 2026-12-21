import React, { useEffect, useState } from "react";
import { request } from "../api";
import Icon from "./icons";
import { Field, Form, Password, Phone, passwordCheck, useFeedback } from "./ui";

const TITLES = { login: "Sign in", register: "Create an account", verify: "Enter your code", forgot: "Forgot password", reset: "Choose a new password", waiting: "Waiting for approval" };
const SUBMIT = { login: "Sign in", register: "Create account", verify: "Confirm email", forgot: "Send code", reset: "Change password" };

export default function Auth({ onLogin, onHome }) {
  const { toast } = useFeedback();
  const [step, setStep] = useState("login");
  const [role, setRole] = useState("parent");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [info, setInfo] = useState("");
  const [wait, setWait] = useState(0);
  const [mailReady, setMailReady] = useState(true);
  useEffect(() => { request("/auth/settings").then((s) => setMailReady(s.email_ready)).catch((e) => toast(e.message, "bad")); }, []);
  useEffect(() => { if (!wait) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const show = (next, text = "") => { setStep(next); setInfo(text); setAgain(""); };
  const post = (path, json) => request(`/auth/${path}`, { json });

  const login = async () => {
    try { onLogin(await post("login", { email, password })); } catch (e) {
      if (e.code === "pending_email") show("verify", "Your email address is not confirmed yet. Use \"Send a new code\" if the old one has expired.");
      else if (e.code === "pending_approval") show("waiting"); else throw e;
    }
  };
  const submit = async (v) => {
    if (step === "login") return login();
    if (step === "register") {
      await post("register", { ...v, role, email, password, confirm_password: again });
      setWait(60); show("verify", `We sent a 6-digit code to ${email}. It works for 10 minutes.`);
    } else if (step === "verify") {
      const done = await post("verify", { email, password, code: v.code });
      toast("Email confirmed.");
      if (done.status === "active") onLogin(await post("login", { email, password })); else show("waiting");
    } else if (step === "forgot") {
      await post("forgot", { email });
      setWait(60); setPassword(""); show("reset", `If ${email} has an account, a 6-digit code is on its way.`);
    } else {
      await post("reset", { email, password, confirm_password: again, code: v.code });
      setPassword(""); toast("Password changed."); show("login", "Sign in with your new password.");
    }
    return undefined;
  };
  const resend = async () => { try { await post(step === "reset" ? "forgot" : "resend", { email }); setWait(60); toast("A new code is on its way."); } catch (e) { toast(e.message, "bad"); } };
  const coded = step === "verify" || step === "reset", fresh = step === "register" || step === "reset";

  return <main className="login-page">
    <button className="brand" onClick={onHome}><span className="brand-icon"><Icon name="pulse" size={22} /></span><span>NeuroAI</span></button>
    <section className="login-layout">
      <div className="welcome-panel"><h1>Newborn EEG care, shared by doctors and parents</h1>
        <ul>{[["pulse", "Doctors review EEG recordings and write clear reports."], ["file", "Parents read approved reports and ask questions."], ["shield", "Parents choose which doctor can see their baby's record."]].map(([i, t]) => <li key={t}><Icon name={i} /> {t}</li>)}</ul>
        <button type="button" className="text-action" onClick={onHome}>About the project</button></div>
      <div className="login-card"><h2>{TITLES[step]}</h2>
        {info && <div className="notice-box" role="status">{info}</div>}
        {coded && !mailReady && <div className="notice-box"><strong>Email is not set up on this server</strong><p>The code is printed in the black server window instead.</p></div>}
        {step === "waiting" ? <><p>Your email address is confirmed. An administrator checks every doctor's registration before the account opens. You will get an email when it is ready.</p><button className="secondary-button" onClick={() => show("login")}>Back to sign in</button></>
          : <Form key={step} onSubmit={submit} submit={SUBMIT[step]} check={fresh ? passwordCheck : undefined}>
            {step === "register" && <><div className="choice" role="radiogroup" aria-label="Account type">{[["parent", "I am a parent"], ["doctor", "I am a doctor"]].map(([k, t]) => <label key={k} className={role === k ? "on" : ""}><input type="radio" checked={role === k} onChange={() => setRole(k)} />{t}</label>)}</div>
              <Field label="Full name"><input name="name" required minLength={2} maxLength={120} autoComplete="name" /></Field></>}
            {!coded && <Field label="Email address"><input name="email" type="email" required maxLength={254} value={email} autoComplete="username" onChange={(e) => setEmail(e.target.value.trim())} /></Field>}
            {step === "register" && <Phone required />}
            {coded && <Field label="6-digit code"><input name="code" required pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" data-format="The code has 6 digits." autoFocus /></Field>}
            {step !== "forgot" && <Password label={step === "reset" ? "New password" : "Password"} fresh={fresh} value={password} onChange={setPassword} />}
            {fresh && <Password label="Confirm password" name="confirm_password" value={again} onChange={setAgain} />}
            {step === "register" && role === "doctor" && <div className="form-grid">
              <Field label="Medical registration number"><input name="registration_number" required maxLength={60} /></Field>
              <Field label="Specialty"><input name="specialty" required maxLength={120} placeholder="e.g. Neonatology" /></Field>
              <Field label="Clinic or hospital"><input name="clinic_name" required maxLength={160} /></Field>
              <Field label="Qualification"><input name="qualification" maxLength={120} placeholder="e.g. MBBS, MD" /></Field>
              <Field label="Clinic address" wide><input name="clinic_address" maxLength={300} /></Field></div>}
          </Form>}
        <div className="auth-links">
          {step === "login" && <><button type="button" className="text-action" onClick={() => show("register")}>Create an account</button><button type="button" className="text-action" onClick={() => show("forgot")}>Forgot password?</button></>}
          {coded && <button type="button" className="text-action" disabled={wait > 0} onClick={resend}>{wait ? `Send a new code in ${wait} s` : "Send a new code"}</button>}
          {step !== "login" && step !== "waiting" && <button type="button" className="text-action" onClick={() => show("login")}>Back to sign in</button>}</div>
        <p className="disclaimer">Research prototype. Not for diagnosis or treatment decisions.</p>
      </div></section></main>;
}
