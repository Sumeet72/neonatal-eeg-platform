/** Every recording on the server with its analysis state, as on the website's EEG Recordings page. */

import { router } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

import { Muted, Panel, Row } from '@/components/Kit';
import { LoadingState } from '@/components/States';
import { clock, useApi } from '@/lib/server';

const STATUS: Record<string, [string, 'neutral' | 'info' | 'success' | 'danger']> = {
  not_run: ['Not analysed', 'neutral'],
  queued: ['Waiting', 'info'],
  running: ['Analysing', 'info'],
  completed: ['Analysed', 'success'],
  failed: ['Failed', 'danger'],
};

interface Row_ {
  recording_id: string;
  patient: string;
  filename: string;
  duration_seconds: number;
  status: string;
  summary?: { windows_positive: number; windows_scored: number } | null;
}

export function RecordingList() {
  const [rows] = useApi<Row_[]>('/analyses', 15000);
  return (
    <Panel title="All recordings" note="Tap one to see its analysis.">
      {!rows ? (
        <LoadingState />
      ) : !rows.length ? (
        <Muted>No recordings yet.</Muted>
      ) : (
        <View style={{ gap: 8 }}>
          {rows.map((r) => (
            <Row
              key={r.recording_id}
              title={r.filename}
              avatar={r.patient}
              lines={[
                `${r.patient}, ${clock(r.duration_seconds)} long`,
                r.summary ? `${r.summary.windows_positive} of ${r.summary.windows_scored} windows flagged` : null,
              ]}
              badge={{ label: STATUS[r.status]?.[0] ?? r.status, tone: STATUS[r.status]?.[1] }}
              onPress={() => router.push({ pathname: '/analysis', params: { recordingId: r.recording_id } })}
            />
          ))}
        </View>
      )}
    </Panel>
  );
}
