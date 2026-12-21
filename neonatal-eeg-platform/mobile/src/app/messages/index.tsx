import * as React from 'react';

import { NeedsServer } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { ConversationList } from '@/features/shared/Messages';
import { useDataSource } from '@/hooks/useDataSource';

export default function MessagesScreen() {
  const live = useDataSource() === 'live';
  return (
    <Screen showBack eyebrow="MESSAGES" title="Messages" subtitle="One conversation for each baby and family.">
      {live ? <ConversationList /> : <NeedsServer />}
    </Screen>
  );
}
