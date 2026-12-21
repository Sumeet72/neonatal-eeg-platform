import * as React from 'react';

import { MoreMenu } from '@/components/MoreMenu';
import { useApi } from '@/lib/server';
import type { Notifications } from '@/features/types';

export default function AdminMore() {
  const [notes] = useApi<Notifications>('/notifications', 15000);
  return (
    <MoreMenu
      items={[
        { href: '/activity', title: 'Activity log', text: 'Who did what. Never holds medical text.', icon: 'time-outline' },
        { href: '/emails', title: 'Email log', text: 'Every email the server tried to send.', icon: 'mail-outline' },
        { href: '/notifications', title: 'Notifications', text: 'Doctors waiting for approval and more.', icon: 'notifications-outline', count: notes?.unread },
        { href: '/settings', title: 'Settings', text: 'Theme, server and sign out.', icon: 'settings-outline' },
        { href: '/about', title: 'About & research', text: 'What the project is and its limits.', icon: 'information-circle-outline' },
      ]}
    />
  );
}
