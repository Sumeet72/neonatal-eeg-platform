import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Accounts } from '@/features/admin/Admin';

export default function DoctorsScreen() {
  return (
    <Screen eyebrow="ADMINISTRATION" title="Doctor approval">
      <Accounts onlyDoctors />
    </Screen>
  );
}
