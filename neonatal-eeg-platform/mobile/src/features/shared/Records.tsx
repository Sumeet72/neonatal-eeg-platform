/**
 * Pieces shown to both doctors and parents: a report as the reader sees it, a
 * prescription, the signature form, and links from notifications to screens.
 */

import { router } from 'expo-router';
import * as React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { openServerFile } from '@/api/client';
import { AppText } from '@/components/AppText';
import { BadgeTone } from '@/components/Badge';
import { NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Actions, Facts, Feedback, Muted, Row, Tick } from '@/components/Kit';
import { at, day, useAction } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';
import type { AuthRole } from '@/auth/types';
import type { BandRow, Prescription, Report } from '../types';

export const REPORT_LABEL: Record<string, [string, BadgeTone]> = {
  draft: ['Draft', 'warning'],
  approved: ['Approved', 'success'],
  superseded: ['Older version', 'neutral'],
};

export function BandTable({ rows }: { rows?: BandRow[] }) {
  const { colors } = useTokens();
  if (!rows?.length) return null;
  const head = ['Band', 'Range', 'Power µV²', 'RMS µV', 'Share'];
  return (
    <ScrollView horizontal>
      <View>
        {[head, ...rows.map((r) => [r.band, r.range, r.power_uv2.toFixed(1), r.rms_uv.toFixed(1), `${(100 * r.share).toFixed(0)}%`])].map(
          (cells, i) => (
            <View key={i} style={[styles.tr, { borderBottomColor: colors.border }]}>
              {cells.map((c, j) => (
                <AppText key={j} variant="small" style={[styles.td, i === 0 && styles.th]}>
                  {c}
                </AppText>
              ))}
            </View>
          ),
        )}
      </View>
    </ScrollView>
  );
}

/** One report, as the reader sees it. */
export function ReportBody({ report }: { report: Report }) {
  return (
    <View style={styles.gap}>
      <Facts rows={[['Baby', `${report.baby_name} (${report.patient_id ?? ''})`], ...report.facts.recording]} />
      {Object.entries(report.section_titles).map(([key, title]) => (
        <View key={key} style={styles.section}>
          <AppText variant="bodyStrong">{title}</AppText>
          <AppText variant="body">{report.sections[key] || 'Not filled in.'}</AppText>
          {key === 'frequency' ? <BandTable rows={report.facts.bands} /> : null}
        </View>
      ))}
      {report.signature ? (
        <Muted>
          Approved by {report.signature.name}, registration number {report.signature.registration_number}, on {at(report.approved_at)}.
        </Muted>
      ) : null}
    </View>
  );
}

const RX: Record<string, [string, BadgeTone]> = {
  draft: ['Draft', 'warning'],
  issued: ['Active', 'success'],
  replaced: ['Replaced', 'neutral'],
  cancelled: ['Cancelled', 'danger'],
};

/** One prescription with its medicines; `children` are extra buttons. */
export function PrescriptionCard({ rx, children }: { rx: Prescription; children?: React.ReactNode }) {
  const act = useAction();
  return (
    <Row
      title={`${rx.baby_name}, ${rx.rx_no}`}
      avatar={rx.baby_name}
      lines={[`${rx.doctor_name}, ${at(rx.issued_at || rx.created_at)}`]}
      badge={{ label: RX[rx.status]?.[0] ?? rx.status, tone: RX[rx.status]?.[1] }}
    >
      <View style={styles.full}>
        {['cancelled', 'replaced'].includes(rx.status) ? (
          <NoticeBox tone="danger">Do not follow this prescription. {rx.stop_reason ?? ''}</NoticeBox>
        ) : null}
        {rx.items.map((m, i) => (
          <View key={i} style={styles.medicine}>
            <AppText variant="bodyStrong">{m.medicine}</AppText>
            <Muted>
              {[m.dosage, m.route, m.frequency, m.duration && `for ${m.duration}`].filter(Boolean).join(' · ')}
            </Muted>
            {m.instructions ? <Muted>{m.instructions}</Muted> : null}
          </View>
        ))}
        {rx.precautions ? <AppText variant="small">Precautions: {rx.precautions}</AppText> : null}
        {rx.follow_up_date ? <AppText variant="small">Follow-up: {day(rx.follow_up_date)}</AppText> : null}
        <Muted>
          {rx.status === 'draft'
            ? 'Only the doctor can see this draft.'
            : rx.received_at
              ? `Parent confirmed receipt on ${at(rx.received_at)}.`
              : 'The parent has not confirmed receipt yet.'}
        </Muted>
        <Feedback act={act} />
        <Actions>
          {rx.status === 'issued' ? (
            <Button
              label="Open PDF"
              icon="document-outline"
              variant="secondary"
              size="sm"
              fullWidth={false}
              loading={act.busy}
              onPress={() => act.run(() => openServerFile(`/prescriptions/${rx.id}/pdf`, `${rx.rx_no}.pdf`))}
            />
          ) : null}
          {children}
        </Actions>
      </View>
    </Row>
  );
}

/** Typed name plus a tick, needed before a report or prescription becomes final. */
export function SignForm({
  what,
  name,
  onSign,
}: {
  what: 'report' | 'prescription';
  name: string;
  onSign: (body: { signature: string; confirm: boolean }) => Promise<unknown>;
}) {
  const [confirm, setConfirm] = React.useState(false);
  const [signature, setSignature] = React.useState('');
  const act = useAction();
  const sign = () =>
    act.run(async () => {
      if (!confirm) throw new Error(`Confirm that you have reviewed this ${what}.`);
      if (signature.trim().toLowerCase() !== name.trim().toLowerCase()) {
        throw new Error(`Type your name exactly as on your account: ${name}`);
      }
      await onSign({ signature: signature.trim(), confirm });
    });
  return (
    <View style={styles.gap}>
      <Tick checked={confirm} onChange={setConfirm}>{`I have reviewed this ${what} and approve it.`}</Tick>
      <TextField label="Type your full name to sign" hint={name} value={signature} onChangeText={setSignature} autoCorrect={false} />
      <Feedback act={act} />
      <Button label={`Approve and send ${what}`} icon="checkmark-done-outline" loading={act.busy} onPress={sign} />
    </View>
  );
}

/** Turns a website link from a notification ("messages/abc") into an app screen. */
export function openLink(link: string, role: AuthRole) {
  const [page, id] = (link || '').split('/');
  const parent = role === 'parent';
  const target: Record<string, string> = {
    messages: id ? `/messages/${id}` : '/messages',
    appointments: '/appointments',
    reports: parent ? (id ? `/family-reports/${id}` : '/family-reports') : id ? `/reports/${id}` : '/reports',
    babies: parent ? (id ? `/babies/${id}` : '/babies') : '/patients',
    patients: parent ? '/babies' : '/patients',
    alerts: parent ? '/alerts' : '/care',
    updates: '/alerts',
    care: '/care',
    prescriptions: parent ? '/prescriptions' : '/care',
    reminders: parent ? '/reminders' : '/care',
    dashboard: '/dashboard',
    doctors: '/doctors',
    words: '/assistant',
  };
  const href = target[page];
  if (href) router.push(href as never);
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  full: { gap: spacing.sm, width: '100%' },
  section: { gap: 4 },
  medicine: { gap: 2 },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 6 },
  td: { width: 82 },
  th: { fontWeight: '700' },
});
