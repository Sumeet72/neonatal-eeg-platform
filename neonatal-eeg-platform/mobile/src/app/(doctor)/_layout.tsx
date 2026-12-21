/**
 * Doctor tabs. Patient records, the EEG viewer, analysis and single reports open
 * from inside a tab; messages, appointments, care tools and the rest are under More.
 */

import * as React from 'react';

import { TabsFor } from '@/components/TabsFor';
import { useDataSource } from '@/hooks/useDataSource';
import { useApi } from '@/lib/server';
import type { Notifications } from '@/features/types';

export default function DoctorLayout() {
  const live = useDataSource() === 'live';
  const [notes] = useApi<Notifications>(live ? '/notifications' : null, 15000);
  return (
    <TabsFor
      role="doctor"
      tabs={[
        { name: 'dashboard', title: 'Dashboard', icon: 'grid-outline' },
        { name: 'patients/index', title: 'Patients', icon: 'people-outline' },
        { name: 'eeg/index', title: 'EEG', icon: 'pulse-outline' },
        { name: 'reports/index', title: 'Reports', icon: 'document-text-outline' },
        { name: 'more', title: 'More', icon: 'menu-outline', badge: notes?.unread },
      ]}
      hidden={['patients/[patientId]', 'eeg/viewer/[recordingId]', 'reports/[reportId]', 'analysis']}
    />
  );
}
