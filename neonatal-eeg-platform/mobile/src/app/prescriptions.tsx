import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ParentPrescriptions, PickProvider } from '@/features/parent/Parent';

export default function Screen_prescriptions() {
  return (
    <Screen showBack eyebrow="PRESCRIPTIONS" title="Prescriptions">
      <PickProvider>
        <ParentPrescriptions />
      </PickProvider>
    </Screen>
  );
}
