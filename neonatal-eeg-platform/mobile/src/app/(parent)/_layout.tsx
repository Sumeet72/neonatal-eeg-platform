/** Parent tabs. Everything else is under More. */

import * as React from 'react';

import { TabsFor } from '@/components/TabsFor';
import { useApi } from '@/lib/server';
import type { Conversation, Notifications } from '@/features/types';

export default function ParentLayout() {
  const [notes] = useApi<Notifications>('/notifications', 15000);
  const [chats] = useApi<Conversation[]>('/conversations', 15000);
  return (
    <TabsFor
      role="parent"
      tabs={[
        { name: 'home', title: 'Home', icon: 'home-outline' },
        { name: 'babies/index', title: 'My babies', icon: 'happy-outline' },
        { name: 'family-reports/index', title: 'Reports', icon: 'document-text-outline' },
        { name: 'inbox', title: 'Messages', icon: 'chatbubbles-outline', badge: (chats ?? []).reduce((n, c) => n + c.unread, 0) },
        { name: 'more', title: 'More', icon: 'menu-outline', badge: notes?.unread },
      ]}
      hidden={['babies/[babyId]', 'family-reports/[reportId]']}
    />
  );
}
