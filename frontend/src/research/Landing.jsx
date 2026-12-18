import React from "react";
import About from "./About";

export default function Landing({ onEnter }) {
  return (
    <main className="landing">
      <header className="landing-top">
        <div className="brand"><span className="brand-icon">N</span><span>NeuroAI<span className="brand-dot">.</span></span></div>
        <button className="primary-button compact" onClick={onEnter}>Open the application</button>
      </header>
      <section className="hero-banner">
        <div>
          <span className="eyebrow">RESEARCH PROTOTYPE</span>
          <h1>Finding possible seizures in newborn EEG</h1>
          <p>Upload an EDF recording, see which 30-second windows a trained model flags, and check each one against the signal.</p>
          <button className="primary-button compact" onClick={onEnter}>Open the application</button>
        </div>
      </section>
      <About />
    </main>
  );
}
