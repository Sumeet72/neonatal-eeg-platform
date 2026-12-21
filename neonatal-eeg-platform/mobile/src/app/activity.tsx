import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Log } from '@/features/admin/Admin';

export default function ActivityScreen() {
  return (
    <Screen showBack eyebrow="ADMINISTRATION" title="Activity log">
      <Log kind="audit" />
    </Screen>
  );
}
