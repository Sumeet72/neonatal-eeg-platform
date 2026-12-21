import React, { useEffect, useRef, useState } from "react";
import { clock } from "../api";

const NAVY = "#3f62ad", RED = "#c2415d", GAP = "#d4d9e4", INK = "#51658b";

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function prepare(canvas, width, height) {
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const g = canvas.getContext("2d");
  g.scale(scale, scale);
  g.clearRect(0, 0, width, height);
  g.font = "12px sans-serif";
  return g;
}

export function Timeline({ result, start, seconds, onSelect }) {
  const [box, width] = useWidth();
  const [hover, setHover] = useState(null);
  const left = 34, top = 8, plot = 110;
  const total = result.windows.at(-1).end_second;
  const x = (s) => left + (s / total) * (width - left - 4);
  const y = (p) => top + (1 - p) * plot;
  const at = (event) => {
    const r = event.currentTarget.getBoundingClientRect();
    const s = ((event.clientX - r.left - left) / (width - left - 4)) * total;
    return result.windows[Math.min(result.windows.length - 1, Math.max(0, Math.floor(s / 30)))];
  };
  const shown = hover || result.windows.find((w) => w.start_second === Math.floor(start / 30) * 30);
  return (
    <div ref={box}>
      <svg width={width} height={142} role="img" aria-label="Seizure score of each 30-second window" style={{ cursor: "pointer", display: "block" }}
        onMouseMove={(e) => setHover(at(e))} onMouseLeave={() => setHover(null)} onClick={(e) => onSelect(at(e).start_second)}>
        {[0, 0.5, 1].map((p) => <g key={p}><line x1={left} x2={width - 4} y1={y(p)} y2={y(p)} stroke="#e4eaf5" /><text x={left - 6} y={y(p) + 4} textAnchor="end" fontSize="12" fill={INK}>{p}</text></g>)}
        {result.windows.map((w) => {
          const w0 = x(w.start_second), size = Math.max(x(w.end_second) - w0 - 1, 0.6);
          return w.usable
            ? <rect key={w.index} x={w0} width={size} y={y(w.probability)} height={Math.max(y(0) - y(w.probability), 1)} fill={w.prediction ? RED : NAVY} />
            : <rect key={w.index} x={w0} width={size} y={top} height={plot} fill={GAP} />;
        })}
        <line x1={left} x2={width - 4} y1={y(result.threshold)} y2={y(result.threshold)} stroke="#1e315a" strokeDasharray="5 4" />
        <rect x={x(start)} width={Math.max(x(Math.min(start + seconds, total)) - x(start), 2)} y={top - 3} height={plot + 6} fill="none" stroke="#1e315a" strokeWidth="2" />
        {[0, 0.5, 1].map((f) => <text key={f} x={x(f * total)} y={136} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} fontSize="12" fill={INK}>{clock(f * total)}</text>)}
      </svg>
      <div className="legend">
        <span><i style={{ background: NAVY }} />Below threshold</span>
        <span><i style={{ background: RED }} />Flagged</span>
        <span><i style={{ background: GAP }} />Not scored</span>
        <span>Dashed line: threshold {result.threshold.toFixed(2)}</span>
      </div>
      <p className="readout">{shown ? `${clock(shown.start_second)}–${clock(shown.end_second)}: ${shown.usable ? `score ${shown.probability.toFixed(3)}` : `not scored, ${shown.quality.join(", ")}`}` : "\u00a0"}</p>
    </div>
  );
}

export function SignalPlot({ data, visible, flagged, gain }) {
  const [box, width] = useWidth();
  const canvas = useRef(null);
  const channels = data.channels.filter((c) => visible.includes(c.name));
  const row = 54, height = Math.max(channels.length, 1) * row + 26;
  useEffect(() => {
    const g = prepare(canvas.current, width, height);
    const left = 34, plot = width - left - 4;
    const x = (t) => left + ((t - data.start_second) / data.seconds) * plot;
    g.fillStyle = "rgba(194,65,93,0.12)";
    flagged.forEach((f) => {
      const a = Math.max(x(f.start_second), left), b = Math.min(x(f.end_second), width - 4);
      if (b > a) g.fillRect(a, 0, b - a, height - 24);
    });
    g.fillStyle = INK;
    const step = data.seconds > 60 ? 20 : data.seconds > 15 ? 5 : 1;
    for (let t = Math.ceil(data.start_second / step) * step; t <= data.start_second + data.seconds + 0.01; t += step) {
      g.strokeStyle = "#e4eaf5";
      g.beginPath(); g.moveTo(x(t), 0); g.lineTo(x(t), height - 24); g.stroke();
      const last = x(t) > width - 30;
      g.textAlign = last ? "right" : "center";
      if (width > 520 || Math.round(t / step) % 2 === 0) g.fillText(clock(t), last ? width - 2 : x(t), height - 8);
    }
    g.textAlign = "left";
    channels.forEach((c, i) => {
      const middle = i * row + row / 2, y = (v) => middle - Math.max(-1, Math.min(1, v / gain)) * row * 0.48;
      g.fillStyle = "#243b66";
      g.fillText(c.name, 4, middle + 4);
      g.strokeStyle = NAVY;
      g.lineWidth = 1;
      g.beginPath();
      data.time.forEach((t, k) => { g.lineTo(x(t), y(c.low[k])); g.lineTo(x(t), y(c.high[k])); });
      g.stroke();
    });
  }, [data, width, height, gain, visible.join(), flagged]);
  return <div ref={box}><canvas ref={canvas} role="img" aria-label="EEG signal" /></div>;
}

// Dark to light, so higher power is always lighter.
const STOPS = [[38, 34, 87], [57, 88, 151], [62, 141, 160], [121, 190, 139], [246, 226, 125]];
function colour(v) {
  const p = Math.max(0, Math.min(1, v)) * (STOPS.length - 1), i = Math.min(Math.floor(p), STOPS.length - 2);
  return STOPS[i].map((a, k) => Math.round(a + (STOPS[i + 1][k] - a) * (p - i)));
}

export function Spectrogram({ data }) {
  const [box, width] = useWidth();
  const canvas = useRef(null);
  const height = 210;
  const flat = data.log_power.flat().sort((a, b) => a - b);
  const low = flat[Math.floor(flat.length * 0.02)], high = flat[Math.floor(flat.length * 0.98)];
  useEffect(() => {
    const g = prepare(canvas.current, width, height);
    const left = 34, plotW = width - left - 4, plotH = height - 40;
    const image = document.createElement("canvas");
    image.width = data.log_power[0].length;
    image.height = data.log_power.length;
    const ig = image.getContext("2d"), pixels = ig.createImageData(image.width, image.height);
    data.log_power.forEach((r, f) => r.forEach((v, t) => {
      const k = ((image.height - 1 - f) * image.width + t) * 4;
      pixels.data.set([...colour((v - low) / (high - low || 1)), 255], k);
    }));
    ig.putImageData(pixels, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(image, left, 4, plotW, plotH);
    g.fillStyle = INK;
    g.textAlign = "right";
    [1, 10, 20, 30].forEach((f) => g.fillText(f, left - 6, 4 + plotH * (1 - (f - 0.5) / 30) + 4));
    g.textAlign = "center";
    [0, 10, 20, 30].forEach((t) => g.fillText(t, Math.min(width - 10, left + (t / 30) * plotW), height - 20));
    g.fillText("Seconds into the window", left + plotW / 2, height - 4);
  }, [data, width]);
  const ramp = STOPS.map((c) => `rgb(${c})`).join(",");
  return (
    <div ref={box}>
      <p className="axis-title">Frequency (Hz)</p>
      <canvas ref={canvas} role="img" aria-label={`Spectrogram of ${data.channel}`} />
      <div className="legend"><span>{low.toFixed(1)} <i style={{ width: 90, background: `linear-gradient(90deg,${ramp})` }} /> {high.toFixed(1)} log power, as the model receives it</span></div>
    </div>
  );
}

export function Curve({ title, points, xLabel, yLabel, baseline, mark }) {
  const size = 270, pad = 40, s = size - pad - 10;
  const x = (v) => pad + v * s, y = (v) => 10 + (1 - v) * s;
  return (
    <figure className="curve">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={title}>
        {[0, 0.5, 1].map((v) => <g key={v} fontSize="12" fill={INK}>
          <line x1={pad} x2={x(1)} y1={y(v)} y2={y(v)} stroke="#e4eaf5" />
          <text x={pad - 6} y={y(v) + 4} textAnchor="end">{v}</text>
          <text x={x(v)} y={y(0) + 16} textAnchor="middle">{v}</text></g>)}
        <line x1={x(0)} y1={y(baseline[0])} x2={x(1)} y2={y(baseline[1])} stroke="#9aa8c3" strokeDasharray="5 4" />
        <polyline points={points.map((p) => `${x(p[0])},${y(p[1])}`).join(" ")} fill="none" stroke={NAVY} strokeWidth="2" />
        {mark && <circle cx={x(mark[0])} cy={y(mark[1])} r="5" fill={RED} />}
        <text x={x(0.5)} y={size - 4} textAnchor="middle" fontSize="12" fill={INK}>{xLabel}</text>
        <text transform={`translate(11 ${y(0.5)}) rotate(-90)`} textAnchor="middle" fontSize="12" fill={INK}>{yLabel}</text>
      </svg>
    </figure>
  );
}
