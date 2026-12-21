import * as React from 'react';

import { MoreMenu, MoreItem } from '@/components/MoreMenu';
import { useDataSource } from '@/hooks/useDataSource';
import { useApi } from '@/lib/server';
import type { Conversation, Notifications } from '@/features/types';

export default function DoctorMore() {
  const live = useDataSource() === 'live';
  const [notes] = useApi<Notifications>(live ? '/notifications' : null, 15000);
  const [chats] = useApi<Conversation[]>(live ? '/conversations' : null, 15000);
  const items: MoreItem[] = live
    ? [
        { href: '/messages', title: 'Messages', text: 'Talk with parents about their baby.', icon: 'chatbubbles-outline', count: (chats ?? []).reduce((n, c) => n + c.unread, 0) },
        { href: '/appointments', title: 'Appointments', text: 'Requests, bookings, your weekly hours.', icon: 'calendar-outline' },
        { href: '/care', title: 'Care & alerts', text: 'Alerts, prescriptions and reminders for parents.', icon: 'medkit-outline' },
        { href: '/notifications', title: 'Notifications', text: 'Everything that happened.', icon: 'notifications-outline', count: notes?.unread },
        { href: '/profile', title: 'Profile', text: 'Your clinic details and phone number.', icon: 'person-outline' },
        { href: '/settings', title: 'Settings', text: 'Theme, server and sign out.', icon: 'settings-outline' },
        { href: '/about', title: 'About & research', text: 'How the analysis works and its limits.', icon: 'information-circle-outline' },
      ]
    : [
        { href: '/settings', title: 'Settings', text: 'Theme and sign out of the demonstration.', icon: 'settings-outline' },
        { href: '/about', title: 'About & research', text: 'How the analysis works and its limits.', icon: 'information-circle-outline' },
      ];
  return <MoreMenu items={items} />;
}
