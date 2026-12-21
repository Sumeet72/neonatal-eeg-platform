import * as React from 'react';

import { Screen } from '@/components/Screen';
import { ConversationList } from '@/features/shared/Messages';

export default function InboxScreen() {
  return (
    <Screen eyebrow="DOCTOR COMMUNICATION" title="Messages" subtitle="One conversation for each baby and doctor.">
      <ConversationList />
    </Screen>
  );
}
