/**
 * Doctor dashboard (compact, premium medical-research layout).
 *
 * Order: compact header + settings action → demonstration-data notice →
 * overview + upload action → 2×2 statistic cards → analysis-engine status
 * panel → recent patients.
 *
 * All figures are demonstration values (MockBanner is mandatory here).
 * Candidate events never display fabricated counts: `detected_seizure_events`
 * is null in the backend contract and is rendered as a neutral "—" state.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Badge } from '@/components/Badge';
import { Disclaimer, MockBanner, NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card, StatCard } from '@/components/Card';
import { Panel, Row } from '@/components/Kit';
import { useApi } from '@/lib/server';
import { SectionHeader } from '@/components/Layout';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { StatusPanel } from '@/components/StatusPanel';
import { repositories } from '@/data/repositories';
import { useAsync } from '@/hooks/useAsync';
import { useDataSource } from '@/hooks/useDataSource';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardScreen() {
  const { colors } = useTokens();
  const { session } = useAuth();
  const live = useDataSource() === 'live';
  const { data, loading, error, reload } = useAsync(() => repositories.dashboard.get(), [live]);

  const displayName = session?.displayName ?? 'Clinician';
  // "Dr Meera Iyer (demo)" → "Dr Meera"; "Demo Clinician" → "Demo"
  const words = displayName.replace(/\s*\(.*\)$/, '').split(' ');
  const firstName = /^dr\.?$/i.test(words[0] ?? '') && words[1] ? `${words[0]} ${words[1]}` : words[0];

  return (
    <Screen
      eyebrow="CLINICAL WORKSPACE"
      title={`${greeting()}, ${firstName}`}
      subtitle="Neonatal EEG dashboard"
      titleVariant="h2"
      headerRight={
        <Pressable
          onPress={() => router.push('/settings')}
          accessibilityRole="button"
          accessibilityLabel="Open settings"
          style={({ pressed }) => [
            styles.headerAction,
            { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Ionicons name="settings-outline" size={18} color={colors.primaryPressed} />
        </Pressable>
      }
    >
      <MockBanner what="sample dashboard statistics" compact />

      {loading ? (
        <LoadingState title="Loading dashboard…" description={live ? 'Fetching your patients from the server.' : 'Preparing demonstration statistics.'} />
      ) : error ? (
        <ErrorState title="Dashboard unavailable" description={error} actionLabel="Try again" onAction={reload} />
      ) : data ? (
        <>
          {/* Overview — informative but compact */}
          <Card accent="accent" padding={spacing.lg} style={styles.overview}>
            <AppText variant="eyebrow" tone="muted">
              DASHBOARD OVERVIEW
            </AppText>
            <AppText variant="h3" style={styles.overviewHeading}>
              Neonatal EEG workspace
            </AppText>
            <AppText variant="small" tone="muted">
              Review recordings and manage patient information from one place.
            </AppText>
            <Button
              label="Upload EEG"
              icon="cloud-upload-outline"
              size="sm"
              fullWidth={false}
              onPress={() => router.push('/eeg')}
              style={styles.overviewButton}
            />
          </Card>

          {/* Statistics — balanced 2×2 grid */}
          <View style={styles.statGrid}>
            <StatCard
              icon="people-outline"
              label="Total patients"
              value={String(data.totalPatients)}
              caption={live ? 'Babies linked to you.' : 'Demonstration records.'}
              style={styles.statCard}
            />
            <StatCard
              icon="pulse-outline"
              label="EEG recordings"
              value={String(data.totalRecordings)}
              accent="highlight"
              caption={live ? 'Uploaded EEG files.' : 'Demonstration files.'}
              style={styles.statCard}
            />
            <StatCard
              icon="analytics-outline"
              label="Completed analyses"
              value={String(data.analysesCompleted)}
              caption={live ? 'Scored by the model.' : 'None have been run.'}
              style={styles.statCard}
            />
            <StatCard
              icon="flash-outline"
              label="Candidate events"
              value={data.detectedSeizureEvents === null ? '—' : String(data.detectedSeizureEvents)}
              valueTone={data.detectedSeizureEvents === null ? 'muted' : undefined}
              accent="highlight"
              caption={data.detectedSeizureEvents === null ? 'Not shown in the demonstration.' : 'Flagged for review, not confirmed.'}
              style={styles.statCard}
            />
          </View>

          {live ? <Attention /> : null}

          {/* Analysis engine — honest availability state */}
          <View style={styles.panelSpacing}>
            <StatusPanel
              title="Analysis engine"
              statusLabel={data.model?.label ?? 'Not connected'}
              message={data.model?.message ?? 'Sign in to the server to run the trained seizure model.'}
              onAction={() => router.push('/analysis')}
              actionLabel="Open analysis status"
            />
          </View>

          {/* Scientific integrity — kept accessible in one compact line */}
          <NoticeBox tone="info">
            {live
              ? 'Flagged windows point you to parts of the recording to check. The model misses about half of seizure windows, so an unmarked recording is not proof of no seizures.'
              : 'Seizure probabilities and events are never shown in the demonstration, because no model is run.'}
          </NoticeBox>

          {/* Recent patients */}
          <SectionHeader
            title="Recent patients"
            caption={live ? 'Most recently added babies.' : 'Most recent sample records.'}
            right={
              <Pressable onPress={() => router.push('/patients')} accessibilityRole="link" hitSlop={8}>
                <AppText variant="small" tone="accent" style={styles.link}>
                  See all
                </AppText>
              </Pressable>
            }
          />
          {data.recentPatients.length === 0 ? (
            <EmptyState
              title="No patients yet"
              description={live ? 'Babies appear here after a parent sends you a request on the website and you accept it.' : 'Sample patients will appear here once records exist.'}
              icon="people-outline"
            />
          ) : (
            <View style={styles.patientList}>
              {data.recentPatients.map((patient) => (
                <Card
                  key={patient.id}
                  padded={false}
                  onPress={() =>
                    router.push({ pathname: '/patients/[patientId]', params: { patientId: String(patient.id) } })
                  }
                  accessibilityLabel={`Open profile of ${patient.name}`}
                >
                  <View style={styles.patientRow}>
                    <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
                      <AppText variant="small" tone="accent" style={styles.avatarText}>
                        {patient.name.slice(0, 1)}
                      </AppText>
                    </View>
                    <View style={styles.patientText}>
                      <AppText variant="bodyStrong" numberOfLines={1}>
                        {patient.name}
                      </AppText>
                      <AppText variant="caption" tone="muted" numberOfLines={1}>
                        {patient.patientId} · {patient.hospitalUnit ?? 'Unit not recorded'}
                        {patient.ageDays !== null ? ` · ${patient.ageDays} days` : ''}
                      </AppText>
                    </View>
                    <Badge label={patient.status} tone={patient.status === 'Active' ? 'success' : 'neutral'} />
                    <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
                  </View>
                </Card>
              ))}
            </View>
          )}

          <Disclaimer />
        </>
      ) : null}
    </Screen>
  );
}

/** Requests, report drafts and unconfirmed urgent alerts on the server. */
function Attention() {
  const [d] = useApi<{ requests: number; drafts: number; unconfirmed_alerts: number }>('/dashboard', 20000);
  if (!d || !(d.requests || d.drafts || d.unconfirmed_alerts)) return null;
  return (
    <View style={styles.panelSpacing}>
      <Panel title="Needs your attention" accent="highlight">
        {d.requests ? (
          <Row title={`${d.requests} parent request${d.requests > 1 ? 's' : ''} waiting`} lines={['Accept or decline on the Patients tab.']} onPress={() => router.push('/patients')} />
        ) : null}
        {d.drafts ? (
          <Row title={`${d.drafts} report draft${d.drafts > 1 ? 's' : ''}`} lines={['Finish, sign and send them.']} onPress={() => router.push('/reports')} />
        ) : null}
        {d.unconfirmed_alerts ? (
          <Row
            title={`${d.unconfirmed_alerts} urgent alert${d.unconfirmed_alerts > 1 ? 's' : ''} not confirmed yet`}
            lines={['The parent has not confirmed reading it. Consider calling the family.']}
            highlight="danger"
            onPress={() => router.push('/care' as never)}
          />
        ) : null}
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  headerAction: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overview: { marginTop: spacing.sm, gap: spacing.xs },
  overviewHeading: { marginTop: 2 },
  overviewButton: { marginTop: spacing.sm, alignSelf: 'flex-start' },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  statCard: { flexBasis: '47%', flexGrow: 1, flexShrink: 1, minWidth: 0 },
  panelSpacing: { marginTop: spacing.md },
  link: { fontWeight: '700' },
  patientList: { gap: spacing.sm },
  patientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  patientText: { flex: 1, minWidth: 0 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontWeight: '800' },
});
