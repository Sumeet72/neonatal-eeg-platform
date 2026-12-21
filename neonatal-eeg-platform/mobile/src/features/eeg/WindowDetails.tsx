/**
 * For the 30-second window on screen: the spectrogram of one channel and the
 * frequency bands, as on the website's viewer.
 */

import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { AppText } from '@/components/AppText';
import { Muted, Panel, Segments } from '@/components/Kit';
import { LoadingState } from '@/components/States';
import { useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { BandTable } from '../shared/Records';
import type { BandRow } from '../types';

const CHANNELS = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4', 'Cz'];

interface Spectrogram {
  frequency_hz: number[];
  log_power: number[][];
  quality: { usable: boolean; reasons: string[] };
}

/** Low power dark purple, high power pale yellow. */
function colour(t: number): string {
  const stops = [
    [40, 20, 70],
    [110, 60, 140],
    [210, 110, 110],
    [250, 220, 140],
  ];
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function Heatmap({ data, width }: { data: Spectrogram; width: number }) {
  const rows = data.log_power;
  const flat = rows.flat();
  const lo = Math.min(...flat);
  const hi = Math.max(...flat);
  const height = 150;
  const h = height / rows.length;
  const w = width / (rows[0]?.length || 1);
  return (
    <Svg width={width} height={height} accessibilityLabel="Spectrogram: time across, frequency up, brighter means more power">
      {rows.map((row, r) =>
        row.map((v, c) => (
          <Rect key={`${r}-${c}`} x={c * w} y={height - (r + 1) * h} width={w + 0.5} height={h + 0.5} fill={colour(hi > lo ? (v - lo) / (hi - lo) : 0)} />
        )),
      )}
    </Svg>
  );
}

export function WindowDetails({ recordingId, start }: { recordingId: string; start: number }) {
  const windowIndex = Math.floor(start / 30);
  const [channel, setChannel] = React.useState('F3');
  const [width, setWidth] = React.useState(0);
  const [spec, specError] = useApi<Spectrogram>(`/analysis/${recordingId}/spectrogram?window=${windowIndex}&channel=${channel}`);
  const [bands, bandsError] = useApi<{ method: string; median: BandRow[] }>(`/analysis/${recordingId}/bands?start=${windowIndex * 30}`);
  const top = spec?.frequency_hz.length ? spec.frequency_hz[spec.frequency_hz.length - 1] : 30;
  return (
    <>
      <Panel title={`Spectrogram, window ${windowIndex + 1}`} note={`${windowIndex * 30}–${windowIndex * 30 + 30} s. Time goes across, frequency up to ${Math.round(top)} Hz. Brighter means more power.`}>
        <Segments value={channel} onChange={setChannel} options={CHANNELS.map((c) => [c, c] as [string, string])} />
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {spec && width > 0 ? <Heatmap data={spec} width={width} /> : specError ? <Muted>{specError}</Muted> : <LoadingState />}
        </View>
        {spec && !spec.quality.usable ? <Muted>This window was not scored: {spec.quality.reasons.join(', ')}</Muted> : null}
      </Panel>
      <Panel title="Frequency bands" note="Median across the nine channels for this 30-second window.">
        {bands ? (
          <>
            <BandTable rows={bands.median} />
            <AppText variant="caption" tone="faint" style={styles.note}>
              {bands.method}. Delta and theta make up most of a newborn&apos;s activity; band shares are a description, not a diagnosis.
            </AppText>
          </>
        ) : bandsError ? (
          <Muted>{bandsError}</Muted>
        ) : (
          <LoadingState />
        )}
      </Panel>
    </>
  );
}

const styles = StyleSheet.create({
  note: { marginTop: spacing.xs },
});
