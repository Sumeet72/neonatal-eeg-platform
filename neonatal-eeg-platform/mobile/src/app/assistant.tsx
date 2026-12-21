import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Assistant } from '@/features/parent/Parent';

export default function AssistantScreen() {
  const { reportId } = useLocalSearchParams<{ reportId?: string }>();
  return (
    <Screen showBack eyebrow="WORD ASSISTANT" title="Medical word assistant">
      <Assistant reportId={reportId} />
    </Screen>
  );
}
