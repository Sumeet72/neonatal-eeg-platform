import React, { useEffect, useState } from "react";
import { request } from "../api";
import Icon from "./icons";
import { BabyAvatar, Badge, EMERGENCY, at, go, route, useLoad, useSession } from "./ui";

export const PORTAL = { parent: "Parent portal", doctor: "Doctor portal", admin: "Administration" };

/** The frame of every signed-in page. `pages` holds [key, label, icon] lists. */
export default function Shell({ pages, home, title, detail, children, emergency, badges = {} }) {
  const { token, user, logout } = useSession();
  const [small, setSmall] = useState(() => localStorage.getItem("neuroai_sidebar") === "small");
  const [drawer, setDrawer] = useState(false);
  const [focus, setFocus] = useState(false);
  const [bell, setBell] = useState(false);
  const [notes, , reload] = useLoad("/notifications", 15000);
  const path = route(), here = path.split("/")[0] || home;
  useEffect(() => { setBell(false); setDrawer(false); }, [path]);
  useEffect(() => {
    const key = (e) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) { setBell(false); setDrawer(false); setFocus(false); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const resize = () => { localStorage.setItem("neuroai_sidebar", small ? "wide" : "small"); setSmall(!small); };
  const read = (n) => { request(`/notifications/read?notification_id=${n.id}`, { token, method: "POST" }).then(reload).catch(() => {}); setBell(false); if (n.link) go(n.link); };
  const counts = { ...badges, notifications: notes?.unread };
  return <div className={`app-shell ${small ? "small" : ""} ${drawer ? "drawer" : ""} ${focus ? "focus" : ""}`}>
    <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById("content").focus(); }}>Skip to content</a>
    {!focus && <aside className="sidebar" aria-label="Menu">
      <div className="side-top"><button className="brand" onClick={() => go(home)} aria-label="NeuroAI, go to the first page"><span className="brand-icon"><Icon name="pulse" size={22} /></span><span className="word">NeuroAI</span></button>
        <button className="icon-button only-phone" aria-label="Close menu" onClick={() => setDrawer(false)}><Icon name="x" /></button></div>
      <p className="side-label word">{PORTAL[user.role]}</p>
      <nav>{pages.map(([key, text, icon]) => <button key={key} className={`nav-item ${here === key ? "active" : ""}`} aria-current={here === key ? "page" : undefined} aria-label={text} data-tip={text} onClick={() => { go(key); setDrawer(false); }}><Icon name={icon} /><span className="word">{text}</span>{counts[key] ? <span className="count">{counts[key]}</span> : null}</button>)}</nav>
      <div className="side-end"><button className="nav-item" aria-label="Log out" data-tip="Log out" onClick={logout}><Icon name="logout" /><span className="word">Log out</span></button>
        <button className="nav-item not-phone" aria-label={small ? "Expand menu" : "Collapse menu"} data-tip="Expand menu" aria-expanded={!small} onClick={resize}><Icon name={small ? "right" : "left"} /><span className="word">Collapse menu</span></button></div>
    </aside>}
    {drawer && <button className="veil" aria-label="Close menu" onClick={() => setDrawer(false)} />}
    <main className="main-content" id="content" tabIndex={-1}>
      {focus ? <div className="focus-bar"><strong>{detail || title}</strong><button className="secondary-button" onClick={() => setFocus(false)}><Icon name="shrink" size={18} /> Exit full workspace</button></div>
        : <header className="topbar"><button className="icon-button only-phone" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}><Icon name="menu" /></button>
          <div className="titles"><nav className="crumbs" aria-label="Breadcrumb">{title !== pages[0][1] && <><button onClick={() => go(home)}>{pages[0][1]}</button><span>/</span></>}{detail ? <><button onClick={() => go(here)}>{title}</button><span>/</span><b>{detail}</b></> : <b>{title}</b>}</nav><h1>{detail || title}</h1></div>
          <button className="icon-button" aria-label="Full workspace: hide the menu" title="Full workspace" onClick={() => setFocus(true)}><Icon name="expand" /></button>
          <div className="bell"><button className="icon-button" aria-label={`Notifications, ${notes?.unread || 0} unread`} aria-expanded={bell} onClick={() => setBell(!bell)}><Icon name="bell" />{notes?.unread ? <span className="count">{notes.unread}</span> : null}</button>
            {bell && <div className="bell-list"><strong>Notifications</strong>{!notes?.items.length ? <p className="muted">Nothing yet.</p> : notes.items.slice(0, 6).map((n) => <Note key={n.id} n={n} onOpen={read} />)}<button className="text-action" onClick={() => go("notifications")}>See all notifications</button></div>}</div>
          <button className="who not-phone" onClick={() => go("profile")}><span>{user.name}</span><small>{user.role === "admin" ? "Administrator" : user.role === "doctor" ? "Doctor" : "Parent"}</small></button></header>}
      {emergency && !focus && <div className="emergency" role="note"><Icon name="alert" />{EMERGENCY}</div>}
      <div className="page">{children}</div>
      <p className="disclaimer">Research prototype. Not for diagnosis or treatment decisions.</p>
    </main>
  </div>;
}

export function Note({ n, onOpen }) {
  return <button className={`note ${n.read_at ? "" : "new"} ${n.priority}`} onClick={() => onOpen(n)}>{n.baby_id ? <BabyAvatar id={n.baby_id} size={34} /> : <span className="avatar-circle neutral" style={{ width: 34, height: 34 }}><Icon name="bell" size={16} /></span>}
    <span><strong>{n.priority === "urgent" && <Badge tone="bad">Urgent</Badge>} {n.title}</strong>{n.body && <span>{n.body}</span>}<small>{at(n.created_at)}</small></span></button>;
}
