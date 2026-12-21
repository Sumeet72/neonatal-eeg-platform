/**
 * Report list (demonstration).
 *
 * Reports mirror the backend's report records, which are generated with
 * model outputs unavailable. Nothing here has been produced by an analysis.
 */

import { LiveReportList } from '@/features/doctor/Reports';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Badge } from '@/components/Badge';
import { MockBanner, NoticeBox } from '@/components/Banner';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { repositories } from '@/data/repositories';
import { useAsync } from '@/hooks/useAsync';
import { useDataSource } from '@/hooks/useDataSource';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

function DemoReports() {
  const { colors } = useTokens();
  const live = useDataSource() === 'live';
  const { data, loading, error, reload } = useAsync(() => repositories.reports.list(), [live]);

  return (
    <Screen
      eyebrow="CLINICAL WORKSPACE"
      title="Reports"
      subtitle="Browse generated report records and preview them natively."
    >
      <MockBanner what="sample report records" />

      {loading ? (
        <LoadingState title="Loading reports…" />
      ) : error ? (
        <ErrorState
          title="Reports could not be loaded"
          description={error}
          actionLabel="Try again"
          onAction={reload}
        />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon="document-text-outline"
          title="No reports yet"
          description={live ? 'Reports you write on the website appear here.' : 'Report records will appear here once report generation is connected.'}
        />
      ) : (
        <View style={styles.list}>
          {data.map((report) => (
            <Card
              key={report.id}
              onPress={() =>
                router.push({ pathname: '/reports/[reportId]', params: { reportId: String(report.id) } })
              }
              accessibilityLabel={`Open report ${report.title}`}
            >
              <View style={styles.row}>
                <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
                  <Ionicons name="document-text-outline" size={20} color={colors.accentText} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodyStrong" numberOfLines={2}>
                    {report.title}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {[report.patientName, report.recordingFilename].filter(Boolean).join(' · ')}
                  </AppText>
                  <View style={styles.metaRow}>
                    <AppText variant="caption" tone="faint">
                      {new Date(report.createdAt).toLocaleDateString()}
                    </AppText>
                    <Badge
                      label={live ? report.status : 'Model outputs unavailable'}
                      tone={!live ? 'warning' : report.status === 'Approved' ? 'success' : report.status === 'Draft' ? 'warning' : 'neutral'}
                    />
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
              </View>
            </Card>
          ))}

          <NoticeBox tone="info" title={live ? 'Writing reports' : 'Export formats'}>
            {live
              ? 'Write, edit and approve reports on the website. Approved reports reach the parent; here you can read them and open the PDF.'
              : 'In the demonstration, reports are sample records only.'}
          </NoticeBox>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: {
    width: 42,
    height: 42,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 6, flexWrap: 'wrap' },
});

export default function ReportsScreen() {
  return useDataSource() === 'live' ? <LiveReportList /> : <DemoReports />;
}
