import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Log } from '@/features/admin/Admin';

export default function EmailsScreen() {
  return (
    <Screen showBack eyebrow="ADMINISTRATION" title="Email log">
      <Log kind="email" />
    </Screen>
  );
}
