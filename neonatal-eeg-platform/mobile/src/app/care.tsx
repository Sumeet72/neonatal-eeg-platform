import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';

import { NeedsServer } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { DoctorCare } from '@/features/doctor/Care';
import { useDataSource } from '@/hooks/useDataSource';

export default function CareScreen() {
  const live = useDataSource() === 'live';
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return (
    <Screen showBack eyebrow="CARE & ALERTS" title="Care & alerts" subtitle="Alerts, prescriptions and reminders for linked parents.">
      {live ? <DoctorCare first={tab} /> : <NeedsServer />}
    </Screen>
  );
}
