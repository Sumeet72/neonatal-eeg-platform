import * as React from 'react';

import { NeedsServer } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { NotificationList } from '@/features/shared/Account';
import { useDataSource } from '@/hooks/useDataSource';

export default function NotificationsScreen() {
  const live = useDataSource() === 'live';
  return (
    <Screen showBack eyebrow="NOTIFICATIONS" title="Notifications">
      {live ? <NotificationList /> : <NeedsServer />}
    </Screen>
  );
}
