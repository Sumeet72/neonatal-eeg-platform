import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ParentBaby } from '@/features/parent/Parent';

export default function BabyScreen() {
  const { babyId } = useLocalSearchParams<{ babyId: string }>();
  return (
    <Screen showBack eyebrow="BABY RECORD" title="Record">
      <ParentBaby key={String(babyId)} id={String(babyId)} />
    </Screen>
  );
}
