import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ParentAlerts, PickProvider } from '@/features/parent/Parent';

export default function Screen_alerts() {
  return (
    <Screen showBack eyebrow="MEDICAL ALERTS" title="Alerts from your doctor">
      <PickProvider>
        <ParentAlerts />
      </PickProvider>
    </Screen>
  );
}
