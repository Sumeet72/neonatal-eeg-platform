import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { request } from "../api";
import Icon from "./icons";

export const Session = createContext(null);
export const useSession = () => useContext(Session);
export const go = (path) => { window.location.hash = `/${path}`; };
export const route = () => window.location.hash.replace(/^#\/?/, "");
export const at = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "–");
export const day = (v) => (v ? new Date(`${v}T12:00`).toLocaleDateString([], { dateStyle: "medium" }) : "Not given");
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Loads a path, and again every `every` milliseconds while the page is visible. */
export function useLoad(path, every) {
  const { token } = useSession();
  const [state, setState] = useState({ data: null, error: "" });
  const wanted = useRef(path);
  wanted.current = path;
  const load = useCallback(() => (path ? request(path, { token })
    .then((data) => { if (wanted.current === path) setState({ data, error: "" }); })
    .catch((e) => { if (wanted.current === path) setState((s) => ({ ...s, error: e.message })); }) : Promise.resolve()), [path, token]);
  useEffect(() => {
    setState({ data: null, error: "" });
    load();
    if (!every) return undefined;
    const timer = setInterval(() => { if (!document.hidden) load(); }, every);
    return () => clearInterval(timer);
  }, [load, every]);
  return [state.data, state.error, load];
}

// ------------------------------------------------------------ toasts and confirmation
const FeedbackContext = createContext(null);
export const useFeedback = () => useContext(FeedbackContext);
export function Feedback({ children }) {
  const [toasts, setToasts] = useState([]);
  const [ask, setAsk] = useState(null);
  const [text, setText] = useState("");
  const count = useRef(0), box = useRef(null);
  const toast = useCallback((message, tone = "good") => {
    const id = ++count.current;
    setToasts((t) => [...t.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "bad" ? 9000 : 5000);
  }, []);
  const confirm = useCallback((options) => new Promise((resolve) => { setText(""); setAsk({ ...options, resolve }); }), []);
  const close = (value) => { ask.resolve(value); setAsk(null); };
  useEffect(() => { if (ask && !box.current.open) box.current.showModal(); }, [ask]);
  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  return <FeedbackContext.Provider value={value}>{children}
    <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}><Icon name={t.tone === "bad" ? "alert" : "check"} size={18} /><span>{t.message}</span><button aria-label="Close message" onClick={() => setToasts(toasts.filter((x) => x.id !== t.id))}><Icon name="x" size={14} /></button></div>)}</div>
    {ask && <dialog ref={box} className="dialog" aria-labelledby="ask-title" onCancel={(e) => { e.preventDefault(); close(false); }}>
      <form onSubmit={(e) => { e.preventDefault(); close(ask.input ? text.trim() : true); }}><h2 id="ask-title">{ask.title}</h2>{ask.text && <p>{ask.text}</p>}
        {ask.input && <label className="field"><span>{ask.input} <b className="star">*</b></span><textarea rows={3} required minLength={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>}
        <div className="button-row end"><button type="button" className="secondary-button" onClick={() => close(false)}>Go back</button><button className={`primary-button compact ${ask.danger ? "danger" : ""}`} disabled={!!ask.input && text.trim().length < 3}>{ask.action}</button></div></form></dialog>}
  </FeedbackContext.Provider>;
}

/** Runs one action at a time. Failures show as a toast and stay readable on the page. */
export function useAction() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work, success) => {
    setBusy(true); setError("");
    try { const result = await work(); if (success && result !== false) toast(success); return result; } catch (e) { setError(e.message); toast(e.message, "bad"); return undefined; } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

// ------------------------------------------------------------ small parts
export const Problem = ({ text, retry }) => (text ? <div className="message" role="alert"><span>{text}</span>{retry && <button type="button" className="text-action" onClick={retry}>Try again</button>}</div> : null);
export const Loading = ({ lines = 3 }) => <div className="loading" role="status" aria-label="Loading">{Array.from({ length: lines }, (_, i) => <i key={i} />)}</div>;
export const Badge = ({ tone = "", children }) => <span className={`badge ${tone}`}>{children}</span>;
export const Empty = ({ icon = "info", title, children }) => <div className="empty-state"><span><Icon name={icon} size={24} /></span><strong>{title}</strong>{children && <div>{children}</div>}</div>;
export function Card({ title, note, action, children, className = "" }) {
  return <section className={`content-card ${className}`}>
    {(title || action) && <div className="section-heading"><div>{title && <h2>{title}</h2>}{note && <p>{note}</p>}</div>{action}</div>}
    {children}</section>;
}

/** First letter of the name in a circle. Blue for boys, pink for girls, lavender otherwise. */
export function Avatar({ name, sex, size = 44 }) {
  const tone = sex === "Male" ? "boy" : sex === "Female" ? "girl" : "neutral";
  return <span className={`avatar-circle ${tone}`} style={{ width: size, height: size, fontSize: size * 0.44 }} aria-hidden="true">{[...(name || "?").trim()][0]?.toLocaleUpperCase() || "?"}</span>;
}
export function BabyAvatar({ id, name, size }) {
  const { babies } = useSession();
  const b = (babies || []).find((x) => x.id === id);
  return <Avatar name={b?.full_name || name} sex={b?.sex} size={size} />;
}

/** A list with a search box and pages once it grows long. */
export function Listing({ rows, text, children, size = 8, label = "Search" }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const found = query ? rows.filter((r) => text(r).toLowerCase().includes(query.toLowerCase())) : rows;
  const pages = Math.max(1, Math.ceil(found.length / size)), here = Math.min(page, pages - 1);
  return <>{rows.length > size && <label className="search"><Icon name="search" size={17} /><input type="search" aria-label={label} placeholder={label} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} /></label>}
    {!found.length ? <p className="muted">Nothing matches your search.</p> : children(found.slice(here * size, (here + 1) * size))}
    {pages > 1 && <div className="pager"><button className="secondary-button" disabled={!here} onClick={() => setPage(here - 1)}>Previous</button><span>Page {here + 1} of {pages}</span><button className="secondary-button" disabled={here >= pages - 1} onClick={() => setPage(here + 1)}>Next</button></div>}</>;
}

// ------------------------------------------------------------ forms
const FormContext = createContext(null);
const plain = (label) => String(label).replace(/\s*\(.*\)$/, "");
export const values = (form) => Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== "" && !(v instanceof File && !v.name)));

function fault(el) {
  const v = el.type === "file" ? (el.files.length ? "x" : "") : el.value, label = el.dataset.label || "this field";
  if (el.type === "checkbox") return el.required && !el.checked ? (el.dataset.empty || "Tick this box to continue.") : "";
  if (el.type === "radio") return el.required && ![...el.form.elements].some((x) => x.name === el.name && x.checked) ? (el.dataset.empty || "Choose one.") : "";
  if (!v.trim()) return el.required ? (el.dataset.empty || `${el.tagName === "SELECT" || ["date", "time", "file"].includes(el.type) ? "Choose" : "Enter"} ${label}.`) : el.validity.badInput ? `Enter a complete ${label}.` : "";
  if (el.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Enter a valid email address, for example name@example.com.";
  if (el.minLength > 0 && v.trim().length < el.minLength) return `Use at least ${el.minLength} characters.`;
  if (el.type === "number" && el.min !== "" && Number(v) < Number(el.min)) return `The smallest allowed value is ${el.min}.`;
  if (el.type === "number" && el.max !== "" && Number(v) > Number(el.max)) return `The largest allowed value is ${el.max}.`;
  if (el.type === "date" && el.min && v < el.min) return "Choose a later date.";
  if (el.type === "date" && el.max && v > el.max) return "This date is too late.";
  if (el.validity.patternMismatch) return el.dataset.format || "Check the format.";
  return "";
}

const FIX = "Please correct the fields marked in red.";
/** Checks on submit and when a field is left, and puts server messages under the right field. */
export function Form({ onSubmit, submit, success, check, children, actions, className = "", reset = false, disabled }) {
  const { toast } = useFeedback();
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useRef(null), custom = useRef({});
  const register = useCallback((name, fn) => { custom.current[name] = fn; return () => { delete custom.current[name]; }; }, []);
  const look = () => {
    const found = {};
    for (const el of form.current.elements) if (el.name && el.type !== "hidden" && !el.disabled) { const m = fault(el); if (m && !found[el.name]) found[el.name] = m; }
    for (const [name, fn] of Object.entries(custom.current)) { const m = fn(); if (m) found[name] = m; }
    return { ...(check ? check(values(form.current)) : {}), ...found };
  };
  const only = (name) => { const m = look()[name]; setErrors((e) => { const n = { ...e }; if (m) n[name] = m; else delete n[name]; return n; }); };
  const point = (found) => setTimeout(() => { const el = form.current?.querySelector(Object.keys(found).map((k) => `[data-field="${k}"] input:not([type=hidden]), [data-field="${k}"] select, [data-field="${k}"] textarea, [name="${k}"]`).join(",")); el?.focus(); el?.scrollIntoView({ block: "center" }); }, 0);
  const send = async (event) => {
    event.preventDefault();
    const found = look();
    setErrors(found); setProblem("");
    if (Object.keys(found).length) { setProblem(FIX); point(found); return; }
    setBusy(true);
    const self = form.current;
    try {
      const result = await onSubmit(values(self));
      if (success && result !== false) toast(success);
      if (reset && result !== false) self.reset();
    } catch (e) {
      const named = Object.fromEntries(Object.entries(e.fields || {}).filter(([k]) => self.elements[k] || self.querySelector(`[data-field="${k}"]`)));
      if (Object.keys(named).length) { setErrors(named); setProblem(FIX); point(named); } else { setProblem(e.message); toast(e.message, "bad"); }
    } finally { setBusy(false); }
  };
  const left = (e) => { const name = e.target.name || e.target.closest("[data-field]")?.dataset.field; if (name && e.relatedTarget?.type !== "submit" && !e.target.closest(".no-check")) only(name); };
  const changed = (e) => { const name = e.target.name || e.target.closest("[data-field]")?.dataset.field; if (errors[name]) setTimeout(() => form.current && only(name), 0); };
  const hasStar = React.Children.count(children) > 0;
  return <FormContext.Provider value={{ errors, register }}>
    <form ref={form} noValidate className={`form ${className}`} onSubmit={send} onBlur={left} onChange={changed}>
      {hasStar && <p className="form-note"><b className="star">*</b> Required</p>}
      {children}
      {problem && (problem !== FIX || Object.keys(errors).length > 0) && <div className="message" role="alert">{problem}</div>}
      <div className="button-row"><button type="submit" className="primary-button compact" disabled={busy || disabled}>{busy ? "Please wait…" : submit}</button>{actions}</div>
    </form></FormContext.Provider>;
}

/** Label, star or "optional", hint and message around one input. */
export function Field({ label, hint, children, wide, name, required }) {
  const id = useId(), form = useContext(FormContext);
  const single = React.isValidElement(children) && typeof children.type === "string";
  const key = name || (single && children.props.name), must = required ?? (single && children.props.required);
  const error = form?.errors[key];
  const about = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(" ") || undefined;
  return <div className={`field ${wide ? "wide" : ""} ${error ? "invalid" : ""}`} data-field={key || undefined}>
    <label htmlFor={id}>{plain(label)} {must ? <b className="star" aria-hidden="true">*</b> : form && key ? <em>(optional)</em> : null}</label>
    {single ? React.cloneElement(children, { id, "aria-invalid": error ? true : undefined, "aria-describedby": about, "data-label": `the ${plain(label).toLowerCase()}`, ...children.props }) : typeof children === "function" ? children({ id, about, invalid: !!error }) : children}
    {hint && <small id={`${id}h`}>{hint}</small>}{error && <small id={`${id}e`} className="field-error">{error}</small>}</div>;
}
export function Tick({ name, children, required, empty, ...rest }) {
  const form = useContext(FormContext), error = form?.errors[name];
  return <div className={`tick-field ${error ? "invalid" : ""}`} data-field={name}><label className="tick"><input type="checkbox" name={name} required={required} data-empty={empty} {...rest} /><span>{children} {required && <b className="star" aria-hidden="true">*</b>}</span></label>{error && <small className="field-error">{error}</small>}</div>;
}

export const RULES = [["At least 8 characters", (v) => v.length >= 8], ["At least one letter", (v) => /\p{L}/u.test(v)], ["At least one number or symbol", (v) => /[^\p{L}]/u.test(v)]];
export const passwordCheck = (v) => ({ ...(v.password && RULES.some(([, ok]) => !ok(v.password)) ? { password: "The password does not meet the rules below it." } : {}), ...(v.confirm_password && v.password !== v.confirm_password ? { confirm_password: "The two passwords are not the same." } : {}) });
/** A password box with a show button and, for new passwords, the rules ticked off while typing. */
export function Password({ label = "Password", name = "password", fresh, value, onChange }) {
  const [show, setShow] = useState(false);
  return <><Field label={label} name={name} required>{({ id, about, invalid }) => <span className="password"><input id={id} name={name} type={show ? "text" : "password"} required maxLength={72} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} aria-describedby={about} data-label={`the ${label.toLowerCase()}`} data-empty={name === "confirm_password" ? "Type the password again." : undefined} autoComplete={fresh || name === "confirm_password" ? "new-password" : "current-password"} />
    <button type="button" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow(!show)}><Icon name={show ? "eyeoff" : "eye"} /></button></span>}</Field>
    {fresh && <ul className="rules" aria-label="Password rules">{RULES.map(([t, ok]) => <li key={t} className={ok(value) ? "met" : ""}><Icon name={ok(value) ? "check" : "info"} size={14} />{t}</li>)}</ul>}</>;
}

/** Country and number, checked against the same table as the server. */
export function Phone({ label = "Phone number", name = "phone", required, initial = "" }) {
  const [countries, setCountries] = useState([]);
  const [country, setCountry] = useState("IN");
  const [number, setNumber] = useState("");
  const form = useContext(FormContext);
  useEffect(() => { request("/auth/settings").then((s) => {
    setCountries(s.countries);
    if (!initial) return;
    const known = s.countries.find((c) => c.dial && initial.startsWith(`+${c.dial} `));
    setCountry(known?.code || "ZZ"); setNumber(known ? initial.slice(known.dial.length + 2) : initial);
  }).catch(() => {}); }, [initial]);
  const c = countries.find((x) => x.code === country);
  const latest = useRef(); latest.current = () => {
    let digits = number.replace(/[\s()\-.]/g, "").replace(/^\+/, "");
    if (!digits) return required ? "Enter your phone number." : "";
    if (!c) return "";
    const fits = (d) => new RegExp(`^(?:${c.pattern})$`).test(d);
    if (!fits(digits)) digits = digits.startsWith(c.dial) && c.dial ? digits.slice(c.dial.length) : digits.replace(/^0/, "");
    return fits(digits) ? "" : c.dial ? `Enter a valid phone number for ${c.name}, for example ${c.example}.` : "Enter the country code and number, 8 to 15 digits.";
  };
  useEffect(() => form?.register(name, () => latest.current()), [form?.register, name]);
  return <Field label={label} name={name} required={!!required}>{({ id, about, invalid }) => <span className="phone"><select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>{countries.map((x) => <option key={x.code} value={x.code}>{x.name}{x.dial && ` (+${x.dial})`}</option>)}</select>
    <input id={id} type="tel" autoComplete="tel-national" value={number} placeholder={c?.example} onChange={(e) => setNumber(e.target.value)} aria-invalid={invalid || undefined} aria-describedby={about} /><input type="hidden" name={name} value={number.trim() ? `${country}:${number}` : ""} /></span>}</Field>;
}

export const EMERGENCY = "This website is not an emergency service. Do not wait for a message or a doctor's reply here. If your baby is having a seizure, struggling to breathe, turning blue or cannot be woken, call your local emergency number (112 in India) or go to the nearest hospital now.";
