import * as React from 'react';

import { Screen } from '@/components/Screen';
import { AddBaby } from '@/features/parent/Parent';

export default function AddBabyScreen() {
  return (
    <Screen showBack eyebrow="MY BABIES" title="Add a baby">
      <AddBaby />
    </Screen>
  );
}
