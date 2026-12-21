/**
 * EegTraceArt — original decorative EEG-style waveform strip drawn with
 * react-native-svg. The trace is generated from a fixed sum of sinusoids
 * with a smooth amplitude envelope (waxing/waning, like real background
 * activity) — it is generative line ART, not a real EEG recording, not a
 * fixture, and never a model output. Use it as decoration only, next to
 * honest labelling.
 */

import * as React from 'react';
import { G, Line, Path, Svg } from 'react-native-svg';

import { useTokens } from '@/theme/ThemeProvider';

interface EegTraceArtProps {
  width: number;
  height?: number;
  /** Draw the faint background grid lines. */
  showGrid?: boolean;
  /** Accessible description; defaults to an honest decorative label. */
  accessibilityLabel?: string;
}

/** Deterministic waveform: layered sines × a bell-shaped envelope. */
function buildTrace(width: number, height: number, phase: number, amplitude: number): string {
  const mid = height / 2;
  const steps = 140;
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = (t * width).toFixed(1);
    const rhythm =
      Math.sin(t * Math.PI * 18 + phase) * 0.35 +
      Math.sin(t * Math.PI * 41 + 1.3 + phase) * 0.16 +
      Math.sin(t * Math.PI * 7 + 0.6 + phase * 0.5) * 0.28;
    // A burst of higher amplitude near the middle — EEG activity waxes and
    // wanes; the envelope keeps the art lively without randomness.
    const envelope = 0.45 + 0.95 * Math.exp(-(((t - 0.55) * 6) ** 2));
    const y = (mid - rhythm * envelope * amplitude).toFixed(1);
    parts.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
  }
  return parts.join(' ');
}

export function EegTraceArt({
  width,
  height = 64,
  showGrid = true,
  accessibilityLabel = 'Decorative EEG-style waveform illustration — not a real EEG recording',
}: EegTraceArtProps) {
  const { colors } = useTokens();
  const amp = height * 0.3;

  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      accessibilityLabel={accessibilityLabel}
    >
      {showGrid ? (
        <G>
          <Line x1={0} y1={height * 0.25} x2={width} y2={height * 0.25} stroke={colors.chartGrid} strokeWidth={1} />
          <Line x1={0} y1={height * 0.5} x2={width} y2={height * 0.5} stroke={colors.chartGrid} strokeWidth={1} />
          <Line x1={0} y1={height * 0.75} x2={width} y2={height * 0.75} stroke={colors.chartGrid} strokeWidth={1} />
        </G>
      ) : null}
      {/* Soft secondary trace behind the main one */}
      <Path
        d={buildTrace(width, height, 2.1, amp * 0.7)}
        stroke={colors.chartTraceAlt}
        strokeWidth={1.5}
        fill="none"
        opacity={0.5}
      />
      {/* Main trace */}
      <Path
        d={buildTrace(width, height, 0, amp)}
        stroke={colors.chartTrace}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}
