/**
 * The doctor's reports on the server: the list, and one report — edit the draft,
 * preview the PDF, delete it, sign and send it, or start a new version.
 */

import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api, openServerFile } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Badge } from '@/components/Badge';
import { NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { SearchInput, TextField } from '@/components/Inputs';
import { Actions, Feedback, Muted, Panel, Row, Tick } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { ErrorState, LoadingState } from '@/components/States';
import { ask, at, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { BandTable, REPORT_LABEL, ReportBody, SignForm } from '../shared/Records';
import type { Report, ReportRow } from '../types';

const HELP: Record<string, string> = {
  clinical_observations: 'What you saw in the baby and the recording. Only you can fill this in.',
  interpretation: 'Your own reading of the EEG. Only you can fill this in.',
  recommendations: 'What should happen next. Only you can fill this in.',
};

export function LiveReportList() {
  const [rows, error, reload] = useApi<ReportRow[]>('/reports', 20000);
  const [query, setQuery] = React.useState('');
  const shown = (rows ?? []).filter((r) => `${r.baby_name} ${r.report_no} ${r.status}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Screen eyebrow="REPORTS" title="EEG reports" subtitle="Start a report from a recording's analysis screen. Drafts stay private until you approve them.">
      <SearchInput value={query} onChangeText={setQuery} placeholder="Search by baby, number or status" />
      {!rows ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : !rows.length ? (
        <Panel title="No reports yet">
          <Muted>Open a recording, run the analysis and choose “Write report”.</Muted>
          <Button label="Go to patients" variant="secondary" onPress={() => router.push('/patients')} />
        </Panel>
      ) : (
        shown.map((r) => (
          <Row
            key={r.id}
            title={`${r.baby_name}, ${r.report_no}`}
            avatar={r.baby_name}
            lines={[`Version ${r.version}, ${at(r.approved_at || r.created_at)}`, r.opened_at && `Parent opened it ${at(r.opened_at)}`]}
            badge={{ label: REPORT_LABEL[r.status]?.[0] ?? r.status, tone: REPORT_LABEL[r.status]?.[1] }}
            onPress={() => router.push(`/reports/${r.id}` as never)}
          />
        ))
      )}
    </Screen>
  );
}

export function LiveReport({ id }: { id: string }) {
  const { session } = useAuth();
  const [report, error, reload] = useApi<Report>(`/reports/${id}`);
  const [sections, setSections] = React.useState<Record<string, string> | null>(null);
  const [charts, setCharts] = React.useState(true);
  const [dirty, setDirty] = React.useState(false);
  const act = useAction();
  const [loadedFor, setLoadedFor] = React.useState<Report | null>(null);
  if (report && report !== loadedFor) {
    setLoadedFor(report);
    setSections(report.sections);
    setCharts(report.include_charts);
    setDirty(false);
  }

  const title = report ? `${report.report_no} · version ${report.version}` : 'Report';
  if (!report || !sections) {
    return (
      <Screen showBack eyebrow="REPORT" title={title}>
        {error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />}
      </Screen>
    );
  }
  const label = REPORT_LABEL[report.status] ?? [report.status, 'neutral'];
  const save = () => api(`/reports/${id}`, { method: 'PUT', json: { sections, include_charts: charts } }).then(() => setDirty(false));

  if (report.status !== 'draft') {
    return (
      <Screen showBack eyebrow="REPORT" title={title} subtitle={`${report.baby_name} (${report.patient_id})`}>
        <Badge label={label[0]} tone={label[1]} />
        <Feedback act={act} />
        <Actions>
          <Button
            label="Open PDF"
            icon="document-outline"
            size="sm"
            fullWidth={false}
            loading={act.busy}
            onPress={() => act.run(() => openServerFile(`/reports/${id}/pdf`, `${report.report_no}_v${report.version}.pdf`))}
          />
          {report.status === 'approved' ? (
            <Button
              label="Start a new version"
              variant="secondary"
              size="sm"
              fullWidth={false}
              disabled={act.busy}
              onPress={() =>
                act.run(async () => {
                  const next = await api<{ id: string }>(`/reports/${id}/revise`, { method: 'POST' });
                  router.replace(`/reports/${next.id}` as never);
                })
              }
            />
          ) : null}
        </Actions>
        <Panel>
          <ReportBody report={report} />
        </Panel>
      </Screen>
    );
  }

  const change = (k: string, v: string) => {
    setSections({ ...sections, [k]: v });
    setDirty(true);
  };
  return (
    <Screen showBack eyebrow="REPORT DRAFT" title={title} subtitle={`${report.baby_name} (${report.patient_id})`}>
      <Badge label={label[0]} tone={label[1]} />
      <NoticeBox tone="info">
        The measured facts below were filled in from the recording. Check them and change anything you disagree with. The software never writes
        findings, an interpretation or advice.
      </NoticeBox>
      {Object.entries(report.section_titles).map(([k, sectionTitle]) => (
        <Panel key={k} title={sectionTitle} note={HELP[k]} right={HELP[k] && !sections[k]?.trim() ? <Badge label="To fill in" tone="warning" /> : null}>
          <TextField
            accessibilityLabel={sectionTitle}
            value={sections[k] ?? ''}
            onChangeText={(v) => change(k, v)}
            multiline
            numberOfLines={Math.max(4, Math.ceil((sections[k] ?? '').length / 30) + 1)}
            maxLength={8000}
          />
          {k === 'frequency' ? <BandTable rows={report.facts.bands} /> : null}
        </Panel>
      ))}
      <Tick
        checked={charts}
        onChange={(v) => {
          setCharts(v);
          setDirty(true);
        }}
      >
        Include the EEG picture and charts in the PDF
      </Tick>
      <Feedback act={act} />
      <Actions>
        <Button label={dirty ? 'Save draft' : 'Saved'} size="sm" fullWidth={false} disabled={act.busy || !dirty} onPress={() => act.run(save, 'Draft saved.')} />
        <Button
          label="Preview PDF"
          variant="secondary"
          size="sm"
          fullWidth={false}
          disabled={act.busy}
          onPress={() =>
            act.run(async () => {
              await save();
              await openServerFile(`/reports/${id}/preview`, `draft_${report.report_no}.pdf`);
            })
          }
        />
        <Button
          label="Delete draft"
          variant="danger"
          size="sm"
          fullWidth={false}
          disabled={act.busy}
          onPress={async () => {
            if (!(await ask('Delete this draft?', 'This cannot be undone.', 'Delete draft', true))) return;
            const ok = await act.run(() => api(`/reports/${id}`, { method: 'DELETE' }), 'Draft deleted.');
            if (ok) router.replace('/reports');
          }}
        />
      </Actions>
      <Panel
        title="Approve and send"
        note="After approval the report cannot be changed. The parent is notified and can open the PDF. You can still make a new version."
      >
        <SignForm
          what="report"
          name={session?.user?.name ?? ''}
          onSign={async (body) => {
            await save();
            await api(`/reports/${id}/approve`, { json: body });
            reload();
          }}
        />
      </Panel>
      <View style={styles.space} />
      <AppText variant="caption" tone="faint">
        Changes are kept only after “Save draft”, “Preview PDF” or approval.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  space: { height: spacing.sm },
});
