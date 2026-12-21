/**
 * The administrator: accounts and doctor approval, the research results, the
 * activity log and the email log.
 */

import * as React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import { api } from '@/api/client';
import { AppText } from '@/components/AppText';
import { BadgeTone } from '@/components/Badge';
import { Button } from '@/components/Button';
import { StatCard } from '@/components/Card';
import { SearchInput } from '@/components/Inputs';
import { Facts, Feedback, Muted, Panel, Row } from '@/components/Kit';
import { ErrorState, LoadingState } from '@/components/States';
import { ask, at, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

const STATUS: Record<string, [string, BadgeTone]> = {
  active: ['Active', 'success'],
  disabled: ['Disabled', 'danger'],
  pending_email: ['Email not confirmed', 'neutral'],
  pending_approval: ['Waiting for approval', 'warning'],
};
const NAMES: Record<string, string> = {
  babies: 'Babies',
  eegRecordings: 'Recordings',
  reports: 'Reports',
  prescriptions: 'Prescriptions',
  appointments: 'Appointments',
};

interface Account {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
  doctor?: { registration_number: string; qualification?: string; specialty?: string; clinic_name?: string } | null;
}

export function Accounts({ onlyDoctors = false }: { onlyDoctors?: boolean }) {
  const [data, error, reload] = useApi<{ users: Account[]; counts: Record<string, number> }>('/admin/overview', 15000);
  const [query, setQuery] = React.useState('');
  const act = useAction();
  const set = async (u: Account, status: 'active' | 'disabled') => {
    const opening = status === 'active';
    const ok = await ask(
      opening ? `Open ${u.name}'s account?` : `Disable ${u.name}'s account?`,
      opening
        ? u.doctor
          ? `Confirm that you have checked registration number ${u.doctor.registration_number} with the medical council.`
          : 'The person can sign in again.'
        : 'They are signed out at once and cannot sign in.',
      opening ? 'Yes, open the account' : 'Disable account',
      !opening,
    );
    if (!ok) return;
    act.run(async () => {
      await api(`/admin/users/${u.id}/status`, { json: { status } });
      reload();
    }, 'Account updated.');
  };
  if (!data) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  const rows = data.users
    .filter((u) => !onlyDoctors || u.role === 'doctor')
    .filter((u) => `${u.name} ${u.email} ${u.role} ${u.doctor?.registration_number ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <View style={styles.gap}>
      {!onlyDoctors ? (
        <View style={styles.tiles}>
          {Object.entries(data.counts).map(([k, v]) => (
            <StatCard key={k} icon="stats-chart-outline" label={NAMES[k] ?? k} value={String(v)} style={styles.tile} />
          ))}
        </View>
      ) : null}
      <Muted>{onlyDoctors ? 'Check the registration with the medical council before approving.' : 'Administrators cannot open medical records.'}</Muted>
      <SearchInput value={query} onChangeText={setQuery} placeholder="Search accounts" />
      <Feedback act={act} />
      {!rows.length ? <Muted>None yet.</Muted> : null}
      {rows.map((u) => (
        <Row
          key={u.id}
          title={u.name}
          avatar={u.name}
          lines={[
            `${u.email}, ${u.role}, joined ${at(u.created_at)}`,
            u.doctor &&
              `Registration ${u.doctor.registration_number}. ${[u.doctor.qualification, u.doctor.specialty, u.doctor.clinic_name].filter(Boolean).join(', ')}`,
          ]}
          badge={{ label: STATUS[u.status]?.[0] ?? u.status, tone: STATUS[u.status]?.[1] }}
          highlight={u.status === 'pending_approval' ? 'warning' : undefined}
        >
          {u.role !== 'admin' && u.status !== 'pending_email' ? (
            u.status === 'active' ? (
              <Button label="Disable" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => set(u, 'disabled')} />
            ) : (
              <Button label={u.status === 'disabled' ? 'Enable' : 'Approve'} size="sm" fullWidth={false} disabled={act.busy} onPress={() => set(u, 'active')} />
            )
          ) : null}
        </Row>
      ))}
    </View>
  );
}

const pct = (v?: number | null) => (v === null || v === undefined ? '–' : `${(100 * v).toFixed(1)}%`);
const num = (v?: number | null) => (v === null || v === undefined ? '–' : v.toFixed(3));

function Confusion({ tn, fp, fn, tp }: { tn: number; fp: number; fn: number; tp: number }) {
  return (
    <Facts
      rows={[
        ['No seizure, not flagged', tn.toLocaleString()],
        ['No seizure, flagged (false alarms)', fp.toLocaleString()],
        ['Seizure, not flagged (missed)', fn.toLocaleString()],
        ['Seizure, flagged', tp.toLocaleString()],
      ]}
    />
  );
}

function Curve({ title, points, mark }: { title: string; points: [number, number][]; mark?: [number, number] }) {
  const { colors } = useTokens();
  const size = 220;
  const p = (x: number, y: number) => `${8 + x * (size - 16)},${size - 8 - y * (size - 16)}`;
  return (
    <View style={styles.curve}>
      <AppText variant="small" style={styles.strong}>
        {title}
      </AppText>
      <Svg width={size} height={size} accessibilityLabel={title}>
        <Line x1={8} y1={size - 8} x2={size - 8} y2={size - 8} stroke={colors.border} />
        <Line x1={8} y1={8} x2={8} y2={size - 8} stroke={colors.border} />
        <Polyline points={points.map(([x, y]) => p(x, y)).join(' ')} fill="none" stroke={colors.primary} strokeWidth={2} />
        {mark ? <Circle cx={8 + mark[0] * (size - 16)} cy={size - 8 - mark[1] * (size - 16)} r={4} fill={colors.danger} /> : null}
      </Svg>
    </View>
  );
}

export function Research() {
  const [data, error, reload] = useApi<{ performance: any; model: any }>('/admin/performance');
  if (!data) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  const { performance: perf, model } = data;
  const old = perf.historical ?? { models: [], resnet18_thresholds: [] };
  const resnet = old.models?.find((m: any) => String(m.model).includes('ResNet'));
  const sweep: any[] = old.resnet18_thresholds ?? [];
  return (
    <View style={styles.gap}>
      <Panel title="Model in use">
        <Muted>{model?.available ? `${model.version}. ${model.note ?? ''} Threshold ${Number(model.threshold).toFixed(2)}.` : model?.message ?? 'No model.'}</Muted>
      </Panel>
      {perf.combined_runs?.length ? (
        perf.combined_runs.map((run: any) => {
          const w = run.nathan_at_validation_thresholds?.window ?? {};
          const e = run.nathan_at_validation_thresholds?.event ?? {};
          const r = run.nathan_ranking ?? {};
          return (
            <Panel key={run.name} title={run.name} note={`${run.model}, trained on both datasets. Five-fold cross-validation with whole babies held out.`}>
              <AppText variant="bodyStrong">Stevenson recordings</AppText>
              <Facts
                rows={[
                  ['Sensitivity', pct(w.sensitivity)],
                  ['Specificity', pct(w.specificity)],
                  ['Precision', pct(w.precision)],
                  ['F1', pct(w.f1)],
                  ['Accuracy', pct(w.accuracy)],
                  ['Balanced accuracy', pct(w.balanced_accuracy)],
                  ['ROC-AUC', num(r.pooled_roc_auc)],
                  ['PR-AUC', num(r.pooled_pr_auc)],
                  ['Seizure events found', `${e.events_detected ?? '–'} of ${e.seizure_events ?? '–'}`],
                  ['False alarms per hour', num(e.false_alarms_per_hour)],
                ]}
              />
              {w.tn !== undefined ? <Confusion tn={w.tn} fp={w.fp} fn={w.fn} tp={w.tp} /> : null}
              {run.sumit ? (
                <>
                  <AppText variant="bodyStrong">O&apos;Toole recordings</AppText>
                  <Muted>
                    {pct(run.sumit.window_specificity)} of seizure-free windows were correctly left unflagged. {run.sumit.note ?? ''}
                  </Muted>
                  {(run.sumit.positive_recordings ?? []).map((p: any) => (
                    <Muted key={p.recording}>
                      {p.recording}: {p.windows_above_threshold} of {p.windows} windows flagged, highest score {num(p.max_probability)}
                    </Muted>
                  ))}
                </>
              ) : null}
            </Panel>
          );
        })
      ) : (
        <Panel title="Final combined model">
          <Muted>Not trained yet. Results appear here after cross-validation is finished.</Muted>
        </Panel>
      )}
      {resnet ? (
        <Panel title="Older experiment, October 2026" note={old.note}>
          <ScrollView horizontal>
            <View>
              {[['Model', 'Accuracy', 'Sensitivity', 'Specificity', 'Precision', 'F1', 'ROC-AUC', 'PR-AUC'], ...old.models.map((m: any) => [
                m.model, pct(m.accuracy), pct(m.sensitivity), pct(m.specificity), pct(m.precision), pct(m.f1_score), num(m.roc_auc), num(m.pr_auc),
              ])].map((cells: string[], i: number) => (
                <View key={i} style={styles.tr}>
                  {cells.map((c, j) => (
                    <AppText key={j} variant="small" style={[j === 0 ? styles.wide : styles.td, i === 0 && styles.strong]}>
                      {c}
                    </AppText>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
          <AppText variant="bodyStrong">ResNet-18 at threshold 0.40</AppText>
          <Confusion tn={resnet.TN} fp={resnet.FP} fn={resnet.FN} tp={resnet.TP} />
          {sweep.length ? (
            <View style={styles.tiles}>
              <Curve
                title="ROC curve, ResNet-18"
                points={[[1, 1], ...sweep.map((s) => [1 - s.specificity, s.sensitivity] as [number, number]), [0, 0]]}
                mark={[1 - resnet.specificity, resnet.sensitivity]}
              />
              <Curve title="Precision–recall, ResNet-18" points={sweep.map((s) => [s.sensitivity, s.precision] as [number, number])} mark={[resnet.sensitivity, resnet.precision]} />
            </View>
          ) : null}
          <Muted>Curves use the 19 saved thresholds. Red dot: threshold 0.40.</Muted>
        </Panel>
      ) : null}
    </View>
  );
}

export function Log({ kind }: { kind: 'audit' | 'email' }) {
  const [rows, error, reload] = useApi<Record<string, string>[]>(kind === 'audit' ? '/admin/audit?limit=1000' : '/admin/deliveries', 30000);
  const [query, setQuery] = React.useState('');
  const [shown, setShown] = React.useState(40);
  if (!rows) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  const list = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(query.trim().toLowerCase()));
  const clean = (v?: string) => String(v ?? '').replaceAll('_', ' ');
  return (
    <View style={styles.gap}>
      <Muted>{kind === 'audit' ? 'Who did what. It never holds medical text.' : 'Every email the server tried to send.'}</Muted>
      <SearchInput value={query} onChangeText={setQuery} placeholder="Search" />
      {list.slice(0, shown).map((r) =>
        kind === 'audit' ? (
          <Row
            key={r.id}
            title={clean(r.action)}
            lines={[`${r.user_name || 'Someone'} (${r.role || '–'}), ${at(r.created_at)}`, r.entity && `${clean(r.entity)} ${r.entity_id}`, r.detail && clean(r.detail)]}
          />
        ) : (
          <Row
            key={r.id}
            title={`${clean(r.kind)} to ${r.to}`}
            lines={[at(r.created_at)]}
            badge={{ label: clean(r.status), tone: r.status === 'sent' ? 'success' : r.status === 'failed' ? 'danger' : 'neutral' }}
          />
        ),
      )}
      {list.length > shown ? <Button label="Show more" variant="secondary" onPress={() => setShown(shown + 40)} /> : null}
      {!list.length ? <Muted>Nothing here.</Muted> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { flexBasis: '47%', flexGrow: 1 },
  strong: { fontWeight: '700' },
  tr: { flexDirection: 'row', paddingVertical: 5 },
  td: { width: 84 },
  wide: { width: 150 },
  curve: { gap: 4 },
});
