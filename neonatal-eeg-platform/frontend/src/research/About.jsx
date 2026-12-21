import React from "react";

export default function About() {
  return (
    <>
      <section className="content-card">
        <h2>What this is for</h2>
        <p>Newborn seizures often have few outward signs, so they are identified on EEG. This project studies whether a model can point a trained reviewer to the parts of a recording worth checking first.</p>
        <div className="notice-box"><strong>Not a medical device</strong><p>The results are not a diagnosis. An unflagged recording does not rule out seizures.</p></div>
      </section>
      <section className="content-card">
        <h2>How it works</h2>
        <ol className="plain-list">
          <li>Nine electrodes are read: F3, F4, C3, C4, O1, O2, T3, T4 and Cz.</li>
          <li>Each 30-second window is filtered to 0.5–30 Hz and resampled to 256 Hz.</li>
          <li>Windows with pauses or too many flat channels are shown as gaps and not scored.</li>
          <li>A spectrogram of each window goes to a neural network, which returns a score from 0 to 1.</li>
          <li>Neighbouring windows above the threshold are joined into one flagged interval.</li>
        </ol>
      </section>
      <section className="content-card">
        <h2>Datasets</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Dataset</th><th>Babies</th><th>Seizure labels</th></tr></thead>
          <tbody>
            <tr><td><a href="https://doi.org/10.1038/sdata.2019.39" target="_blank" rel="noreferrer">Stevenson et al., 2019</a> ("Nathan")</td><td>79</td><td>Every second, by three experts</td></tr>
            <tr><td><a href="https://doi.org/10.1038/s41597-023-02002-8" target="_blank" rel="noreferrer">O'Toole et al., 2023</a> ("Sumit")</td><td>53</td><td>One yes or no per recording</td></tr>
          </tbody>
        </table></div>
        <p>Only three O'Toole recordings, from two babies, contain seizures, and the times are not known. Training learns from them as whole recordings, and their windows are never treated as confirmed seizures.</p>
      </section>
      <section className="content-card">
        <h2>Limitations</h2>
        <ul className="plain-list">
          <li>Seizure detection can only be measured properly on the Stevenson recordings.</li>
          <li>Scores are not calibrated probabilities.</li>
          <li>The model has not been tested on recordings from any other hospital.</li>
          <li>Seizure start and end times are no finer than 30 seconds.</li>
        </ul>
        <h2>Technology</h2>
        <p>React, FastAPI, MongoDB, PyTorch, MNE, NumPy and SciPy.</p>
      </section>
    </>
  );
}
