import * as React from 'react';

import { AppText } from '@/components/AppText';
import { NoticeBox } from '@/components/Banner';
import { Muted, Panel } from '@/components/Kit';
import { Screen } from '@/components/Screen';

const STEPS = [
  'Nine electrodes are read: F3, F4, C3, C4, O1, O2, T3, T4 and Cz.',
  'Each 30-second window is filtered to 0.5–30 Hz and resampled to 256 Hz.',
  'Windows with pauses or too many flat channels are shown as gaps and not scored.',
  'A spectrogram of each window goes to a neural network, which returns a score from 0 to 1.',
  'Neighbouring windows above the threshold are joined into one flagged interval.',
];
const LIMITS = [
  'Seizure detection can only be measured properly on the Stevenson recordings.',
  'Scores are not calibrated probabilities.',
  'The model has not been tested on recordings from any other hospital.',
  'Seizure start and end times are no finer than 30 seconds.',
];

export default function AboutScreen() {
  return (
    <Screen showBack eyebrow="ABOUT" title="About & research">
      <Panel title="What this is for">
        <AppText variant="body">
          Newborn seizures often have few outward signs, so they are identified on EEG. This project studies whether a model can point a trained
          reviewer to the parts of a recording worth checking first.
        </AppText>
        <NoticeBox tone="warning" title="Not a medical device">
          The results are not a diagnosis. An unflagged recording does not rule out seizures.
        </NoticeBox>
      </Panel>
      <Panel title="How it works">
        {STEPS.map((s, i) => (
          <AppText key={s} variant="body">{`${i + 1}. ${s}`}</AppText>
        ))}
      </Panel>
      <Panel title="Datasets">
        <AppText variant="body">Stevenson et al., 2019 (“Nathan”): 79 babies, seizure labels for every second by three experts.</AppText>
        <AppText variant="body">O&apos;Toole et al., 2023 (“Sumit”): 53 babies, one yes or no per recording.</AppText>
        <Muted>
          Only three O&apos;Toole recordings, from two babies, contain seizures, and the times are not known. Training learns from them as whole
          recordings, and their windows are never treated as confirmed seizures.
        </Muted>
      </Panel>
      <Panel title="Limitations">
        {LIMITS.map((s) => (
          <AppText key={s} variant="body">{`• ${s}`}</AppText>
        ))}
      </Panel>
      <Panel title="Technology">
        <Muted>Phone app: Expo, React Native and TypeScript, first built by Smily Saini. Server: FastAPI, MongoDB, PyTorch, MNE, NumPy and SciPy.</Muted>
      </Panel>
    </Screen>
  );
}
