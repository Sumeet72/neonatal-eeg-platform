import * as React from 'react';

import { NeedsServer } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { Appointments } from '@/features/shared/Appointments';
import { useDataSource } from '@/hooks/useDataSource';

export default function AppointmentsScreen() {
  const live = useDataSource() === 'live';
  return (
    <Screen showBack eyebrow="APPOINTMENTS" title="Appointments">
      {live ? <Appointments /> : <NeedsServer />}
    </Screen>
  );
}
