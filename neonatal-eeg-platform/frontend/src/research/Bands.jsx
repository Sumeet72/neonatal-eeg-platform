import React, { useEffect, useState } from "react";
import { clock, request } from "../api";

/** Power in each frequency band for the 30 seconds being viewed, with what each band means. */
export default function Bands({ id, token, start }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [band, setBand] = useState("delta");
  useEffect(() => {
    let current = true;
    setError("");
    request(`/analysis/${id}/bands?start=${start}`, { token }).then((d) => current && setData(d)).catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [id, start, token]);
  const chosen = data?.definitions.find((b) => b.key === band);
  const usable = data?.channels.filter((c) => c.usable) || [];
  const most = Math.max(0.01, ...usable.map((c) => c.bands[band].share));
  return <section className="content-card">
    <h2>Frequency bands{data ? `, ${clock(data.start_second)}–${clock(data.start_second + data.seconds)}` : ""}</h2>
    {error && <div className="message" role="alert">{error}</div>}
    {!data ? !error && <p>Loading…</p> : <>
      <div className="band-picks">{data.definitions.map((b) => { const m = data.median.find((r) => r.band === b.name); return <button key={b.key} className={band === b.key ? "on" : ""} aria-pressed={band === b.key} onClick={() => setBand(b.key)}><strong>{b.name}</strong><span>{b.low}–{b.high} Hz</span><span>{m ? `${(100 * m.share).toFixed(0)}% of power` : "–"}</span></button>; })}</div>
      <div className="band-detail"><div><h3>{chosen.name}, {chosen.low}–{chosen.high} Hz</h3><p>{chosen.represents}</p><p><strong>In newborns:</strong> {chosen.newborn}</p><p><strong>Take care:</strong> {chosen.caution}</p>
        <p className="muted">Sources: {chosen.sources.map((s, i) => <React.Fragment key={s.url}>{i ? "; " : ""}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></React.Fragment>)}</p></div>
        <div className="table-wrap"><table><thead><tr><th>Electrode</th><th>Power (µV²)</th><th>Amplitude, RMS (µV)</th><th>Share of 0.5–30 Hz power</th></tr></thead><tbody>{data.channels.map((c) => <tr key={c.channel}><td>{c.channel}</td>{c.usable ? <><td>{c.bands[band].power_uv2.toFixed(1)}</td><td>{c.bands[band].rms_uv.toFixed(1)}</td><td><span className="bar"><i style={{ width: `${(100 * c.bands[band].share) / most}%` }} /></span> {(100 * c.bands[band].share).toFixed(0)}%</td></> : <td colSpan={3}>No usable signal</td>}</tr>)}</tbody></table></div></div>
      <p className="muted">{data.method}. Band values change with age, sleep state, movement and electrode contact. They are not a diagnosis.</p></>}
  </section>;
}
