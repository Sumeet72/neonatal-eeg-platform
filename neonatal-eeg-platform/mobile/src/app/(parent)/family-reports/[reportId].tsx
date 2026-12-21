import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';

import { Screen } from '@/components/Screen';
import { FamilyReport } from '@/features/parent/Parent';

export default function FamilyReportScreen() {
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  return (
    <Screen showBack eyebrow="EEG REPORT" title="Report">
      <FamilyReport key={String(reportId)} id={String(reportId)} />
    </Screen>
  );
}
