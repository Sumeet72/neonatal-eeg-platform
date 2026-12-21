import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./style.css";
import { request } from "./api";
import Admin from "./app/Admin";
import Auth from "./app/Auth";
import Doctor from "./app/Doctor";
import Parent from "./app/Parent";
import { Feedback, Session, route, useLoad, useSession } from "./app/ui";
import Landing from "./research/Landing";

const KEY = "neuroai_token";
const HOME = { parent: Parent, doctor: Doctor, admin: Admin };

/** Adds the babies of this account, and which one is selected, to the session. */
function Portal({ path }) {
  const session = useSession();
  const { user } = session;
  const [babies, , refreshBabies] = useLoad(user.role === "admin" ? null : "/babies", 20000);
  useEffect(() => { if (user.role !== "admin") refreshBabies(); }, [path, refreshBabies, user.role]);
  const [picked, setPicked] = useState(() => sessionStorage.getItem("neuroai_baby") || "");
  const pickBaby = useCallback((id) => { sessionStorage.setItem("neuroai_baby", id); setPicked(id); }, []);
  const babyId = babies?.length > 1 && babies.some((b) => b.id === picked) ? picked : "";
  const value = useMemo(() => ({ ...session, babies, refreshBabies, babyId, pickBaby }), [session, babies, refreshBabies, babyId, pickBaby]);
  const Home = HOME[user.role];
  return <Session.Provider value={value}><Home path={path} /></Session.Provider>;
}

export default function App() { return <Feedback><Main /></Feedback>; }

function Main() {
  const [token, setToken] = useState(() => localStorage.getItem(KEY) || "");
  const [user, setUser] = useState(null);
  const [path, setPath] = useState(route());
  const [landing, setLanding] = useState(!token);
  const [problem, setProblem] = useState("");
  const forget = useCallback(() => { localStorage.removeItem(KEY); sessionStorage.removeItem("neuroai_baby"); setToken(""); setUser(null); window.location.hash = ""; }, []);
  const refresh = useCallback(() => request("/auth/me", { token }).then((u) => { setUser(u); setProblem(""); })
    .catch((e) => { if (e.status === 401) forget(); else setProblem(e.message); }), [token, forget]);

  useEffect(() => { if (token) refresh(); }, [token, refresh]);
  useEffect(() => {
    const moved = () => { setPath(route()); window.scrollTo(0, 0); };
    const expired = () => forget();
    const other = (e) => { if (e.key === KEY && e.newValue !== token) window.location.reload(); };
    window.addEventListener("hashchange", moved);
    window.addEventListener("neuroai-signed-out", expired);
    window.addEventListener("storage", other);
    return () => { window.removeEventListener("hashchange", moved); window.removeEventListener("neuroai-signed-out", expired); window.removeEventListener("storage", other); };
  }, [forget, token]);

  const session = useMemo(() => ({ token, user, refresh, logout: () => request("/auth/logout", { token, method: "POST" }).catch(() => {}).finally(forget) }), [token, user, refresh, forget]);
  if (!token) return landing ? <Landing onEnter={() => setLanding(false)} />
    : <Auth onHome={() => setLanding(true)} onLogin={(d) => { localStorage.setItem(KEY, d.access_token); window.location.hash = ""; setUser(d.user); setToken(d.access_token); setLanding(false); }} />;
  if (!user) return <main className="login-page"><div className="login-card" role="status">{problem || "Loading…"}{problem && <button className="secondary-button" onClick={refresh}>Try again</button>}</div></main>;
  return <Session.Provider value={session}><Portal key={user.id} path={path} /></Session.Provider>;
}
