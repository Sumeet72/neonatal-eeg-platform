import React from "react";
import Icon from "../app/icons";
import About from "./About";

const STEPS = [["baby", "The parent adds the baby", "and gives one chosen doctor permission to see the record."], ["pulse", "The doctor reviews the EEG", "with the signal, frequency bands and parts marked by the model."], ["file", "The doctor approves a report", "which the parent can read, download and ask about."]];

export default function Landing({ onEnter }) {
  return <div className="landing">
    <header className="landing-top"><span className="brand"><span className="brand-icon"><Icon name="pulse" size={22} /></span><span>NeuroAI</span></span><button className="primary-button compact" onClick={onEnter}>Sign in</button></header>
    <main><section className="hero"><h1>Newborn EEG care, shared by doctors and parents</h1><p>One place for EEG review, clear reports, messages, prescriptions and appointments.</p><button className="primary-button compact" onClick={onEnter}>Open the application</button></section>
      <section className="three">{STEPS.map(([icon, title, text], i) => <div key={title}><span className="step-icon"><Icon name={icon} /></span><h2>{i + 1}. {title}</h2><p>{text}</p></div>)}</section>
      <About /></main></div>;
}
