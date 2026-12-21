/**
 * Real analysis view (server session).
 *
 * Runs GET /api/analysis/{id} and, when asked, POST /api/analysis/{id}/run,
 * then polls every two seconds until the model has finished.
 */

import { router, useLocalSearchParams } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';

import { api, openServerFile } from '@/api/client';
import { AppText } from '@/components/AppText';
import { Badge } from '@/components/Badge';
import { Disclaimer, NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card, StatCard } from '@/components/Card';
import { DetailRow, SectionHeader } from '@/components/Layout';
import { Screen } from '@/components/Screen';
import { ErrorState, LoadingState } from '@/components/States';
import { repositories } from '@/data/repositories';
import type { AnalysisResult, AnalysisStatus, RecordingSummary } from '@/data/types';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

function clock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

const STATE: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  not_run: { label: 'NOT ANALYSED', tone: 'neutral' },
  queued: { label: 'WAITING', tone: 'info' },
  running: { label: 'ANALYSING', tone: 'info' },
  completed: { label: 'ANALYSED', tone: 'success' },
  failed: { label: 'FAILED', tone: 'danger' },
};

function ScoreStrip({ result, width }: { result: AnalysisResult; width: number }) {
  const { colors } = useTokens();
  const height = 96;
  const count = Math.max(1, result.windows.length);
  const bar = width / count;
  const y = (p: number) => height - p * height;
  return (
    <Svg width={width} height={height} accessibilityLabel={`Scores of ${count} windows; ${result.windowsFlagged} above the threshold`}>
      <Rect x={0} y={0} width={width} height={height} fill={colors.surfaceAlt ?? colors.background} />
      {result.windows.map((w) => {
        const p = w.probability ?? 0;
        return (
          <Rect
            key={w.index}
            x={w.index * bar + 0.5}
            y={w.usable ? y(p) : 0}
            width={Math.max(1, bar - 1)}
            height={w.usable ? Math.max(1, p * height) : height}
            fill={!w.usable ? colors.border : w.flagged ? colors.danger : colors.accent}
            opacity={w.usable ? 1 : 0.5}
          />
        );
      })}
      <Line x1={0} x2={width} y1={y(result.threshold)} y2={y(result.threshold)} stroke={colors.text} strokeWidth={1} strokeDasharray="4 3" />
    </Svg>
  );
}

export function LiveAnalysisScreen() {
  const { colors } = useTokens();
  const params = useLocalSearchParams<{ recordingId?: string; start?: string }>();
  const [recording, setRecording] = React.useState<RecordingSummary | null>(null);
  const [analysis, setAnalysis] = React.useState<AnalysisStatus | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [starting, setStarting] = React.useState(false);
  const [width, setWidth] = React.useState(0);
  const autoStarted = React.useRef(false);

  const fetchState = React.useCallback(async () => {
    const rec = params.recordingId
      ? await repositories.recordings.get(String(params.recordingId))
      : await repositories.analysis.latestRecording();
    return { rec, status: await repositories.analysis.get(rec.id) };
  }, [params.recordingId]);

  const show = React.useCallback((promise: Promise<{ rec: RecordingSummary; status: AnalysisStatus }>, alive: () => boolean = () => true) => {
    promise
      .then(({ rec, status }) => {
        if (!alive()) return;
        setRecording(rec);
        setAnalysis(status);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (alive()) setError(cause instanceof Error ? cause.message : 'The analysis could not be loaded.');
      });
  }, []);

  const load = React.useCallback(() => show(fetchState()), [show, fetchState]);

  const run = React.useCallback(async (id: string) => {
    setStarting(true);
    try {
      await repositories.analysis.run(id);
      setAnalysis(await repositories.analysis.get(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The analysis could not start.');
    } finally {
      setStarting(false);
    }
  }, []);

  React.useEffect(() => {
    let alive = true;
    show(fetchState(), () => alive);
    return () => {
      alive = false;
    };
  }, [show, fetchState]);

  // Start automatically when opened straight after an upload.
  React.useEffect(() => {
    if (params.start === '1' && recording && analysis?.status === 'not_run' && !autoStarted.current) {
      autoStarted.current = true;
      run(recording.id);
    }
  }, [params.start, recording, analysis, run]);

  // Poll while the model is working.
  const busy = analysis?.status === 'queued' || analysis?.status === 'running';
  React.useEffect(() => {
    if (!busy || !recording) return;
    const timer = setInterval(() => {
      repositories.analysis.get(recording.id).then(setAnalysis).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [busy, recording]);

  if (error && !analysis) {
    return (
      <Screen showBack title="Seizure analysis">
        <ErrorState title="Analysis unavailable" description={error} actionLabel="Try again" onAction={load} />
      </Screen>
    );
  }
  if (!recording || !analysis) {
    return (
      <Screen showBack title="Seizure analysis">
        <LoadingState title="Loading analysis…" />
      </Screen>
    );
  }

  const state = STATE[analysis.status] ?? { label: analysis.status.toUpperCase(), tone: 'neutral' as const };
  const result = analysis.result;

  return (
    <Screen showBack eyebrow="SEIZURE ANALYSIS" title={recording.filename} subtitle={`${clock(recording.durationSeconds ?? 0)} long · ${recording.channels.length} channels`}>
      <Card style={styles.statusCard}>
        <View style={styles.row}>
          <Badge label={state.label} tone={state.tone} />
        </View>
        <AppText variant="small" tone="muted">
          {analysis.message}
        </AppText>
        {error ? (
          <AppText variant="small" tone="danger">
            {error}
          </AppText>
        ) : null}
        {analysis.status === 'not_run' || analysis.status === 'failed' ? (
          <Button
            label={analysis.status === 'failed' ? 'Try the analysis again' : 'Run seizure analysis'}
            icon="analytics-outline"
            loading={starting}
            onPress={() => run(recording.id)}
          />
        ) : null}
        {busy ? <LoadingState title="The model is scoring each 30-second window…" description="This usually takes under a minute." /> : null}
      </Card>

      {result ? (
        <>
          <View style={styles.grid}>
            <StatCard icon="grid-outline" label="Windows scored" value={`${result.windowsScored}`} caption={`of ${result.windowsTotal}; ${result.windowsUnusable} unusable`} style={styles.stat} />
            <StatCard icon="flag-outline" label="Flagged windows" value={`${result.windowsFlagged}`} accent="highlight" caption={`${clock(result.flaggedSeconds)} of recording`} style={styles.stat} />
          </View>

          <SectionHeader title="Score of every window" caption={`Red: above the threshold (${result.threshold.toFixed(2)}, dashed line). Grey: unusable.`} />
          <Card>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>{width > 0 ? <ScoreStrip result={result} width={width} /> : null}</View>
            <View style={styles.axis}>
              <AppText variant="caption" tone="muted">0:00</AppText>
              <AppText variant="caption" tone="muted">{clock(recording.durationSeconds ?? 0)}</AppText>
            </View>
          </Card>

          <SectionHeader title="Parts to review" caption={result.intervals.length ? 'Tap a part to see the EEG at that time.' : undefined} />
          {result.intervals.length === 0 ? (
            <Card>
              <AppText variant="small" tone="muted">
                No window reached the threshold. This is not proof that there were no seizures; please
                review the recording.
              </AppText>
            </Card>
          ) : (
            <View style={styles.list}>
              {result.intervals.map((part) => (
                <Card
                  key={part.startSecond}
                  onPress={() =>
                    router.push({ pathname: '/eeg/viewer/[recordingId]', params: { recordingId: recording.id, at: String(part.startSecond) } })
                  }
                  accessibilityLabel={`Open the EEG from ${clock(part.startSecond)}`}
                >
                  <View style={styles.row}>
                    <View style={[styles.dot, { backgroundColor: colors.danger }]} />
                    <View style={styles.flex}>
                      <AppText variant="bodyStrong">
                        {clock(part.startSecond)} – {clock(part.endSecond)}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {part.windows} window{part.windows === 1 ? '' : 's'} · highest score {part.maxProbability.toFixed(2)}
                      </AppText>
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          )}

          <SectionHeader title="Model" />
          <Card padded={false} style={styles.meta}>
            <View style={styles.metaInner}>
              <DetailRow label="Version" value={result.modelVersion} />
              <DetailRow label="Threshold" value={result.threshold.toFixed(3)} />
              <DetailRow label="Note" value={result.modelNote} />
              <DetailRow label="Analysed" value={result.analysedAt ? new Date(result.analysedAt).toLocaleString() : null} />
            </View>
          </Card>

          <NoticeBox tone="warning" title="For review, not diagnosis">
            On babies it had not seen, the model found about 54% of seizure windows and raised about 3
            false alarms per hour. Check every flagged part on the EEG, and look at the rest of the
            recording too. The report you write is yours: the software never writes findings or advice.
          </NoticeBox>
        </>
      ) : null}

      {result ? <ReportActions recordingId={recording.id} start={result.intervals[0]?.startSecond ?? 0} /> : null}
      <Button
        label="Open the EEG viewer"
        icon="pulse-outline"
        variant="secondary"
        onPress={() => router.push({ pathname: '/eeg/viewer/[recordingId]', params: { recordingId: recording.id } })}
      />
      <Disclaimer text="The analysis supports clinical judgement. It is not a diagnosis." />
    </Screen>
  );
}

/** Starts a report draft from this recording, or exports every window's score. */
function ReportActions({ recordingId, start }: { recordingId: string; start: number }) {
  const [busy, setBusy] = React.useState<'' | 'report' | 'csv'>('');
  const [problem, setProblem] = React.useState('');
  const go = async (what: 'report' | 'csv') => {
    setBusy(what);
    setProblem('');
    try {
      if (what === 'report') {
        const report = await api<{ id: string }>('/reports', { json: { recording_id: recordingId, start_second: start } });
        router.push(`/reports/${report.id}` as never);
      } else {
        await openServerFile(`/analysis/${recordingId}/export.csv`, `recording_${recordingId}_windows.csv`, 'text/csv');
      }
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'That did not work.');
    } finally {
      setBusy('');
    }
  };
  return (
    <View style={styles.list}>
      {problem ? <NoticeBox tone="danger">{problem}</NoticeBox> : null}
      <Button label="Write report" icon="create-outline" loading={busy === 'report'} disabled={!!busy} onPress={() => go('report')} />
      <Button
        label="Export window scores (CSV)"
        icon="download-outline"
        variant="secondary"
        loading={busy === 'csv'}
        disabled={!!busy}
        onPress={() => go('csv')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  statusCard: { gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grid: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  stat: { flex: 1, minWidth: 0 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  list: { gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  meta: { borderRadius: radius.lg },
  metaInner: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
});
