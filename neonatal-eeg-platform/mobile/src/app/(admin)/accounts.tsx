import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Accounts } from '@/features/admin/Admin';

export default function AccountsScreen() {
  return (
    <Screen eyebrow="ADMINISTRATION" title="Accounts">
      <Accounts />
    </Screen>
  );
}
