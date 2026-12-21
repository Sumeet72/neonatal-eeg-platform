import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ParentReminders, PickProvider } from '@/features/parent/Parent';

export default function Screen_reminders() {
  return (
    <Screen showBack eyebrow="REMINDERS" title="Medication reminders">
      <PickProvider>
        <ParentReminders />
      </PickProvider>
    </Screen>
  );
}
