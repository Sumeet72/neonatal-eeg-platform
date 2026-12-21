import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ConversationView } from '@/features/shared/Messages';

export default function ConversationScreen() {
  const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
  return (
    <Screen showBack eyebrow="MESSAGES" title="Conversation">
      <ConversationView key={String(conversationId)} id={String(conversationId)} />
    </Screen>
  );
}
