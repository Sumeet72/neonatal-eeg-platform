import * as React from 'react';

import { Screen } from '@/components/Screen';
import { BabyList } from '@/features/parent/Parent';

export default function BabiesScreen() {
  return (
    <Screen eyebrow="MY BABIES" title="My babies" subtitle="Add a baby, then choose the doctor who may see the record.">
      <BabyList />
    </Screen>
  );
}
