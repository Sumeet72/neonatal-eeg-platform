import * as React from 'react';

import { MoreMenu } from '@/components/MoreMenu';
import { useApi } from '@/lib/server';
import type { Alert, Notifications } from '@/features/types';

export default function ParentMore() {
  const [notes] = useApi<Notifications>('/notifications', 15000);
  const [alerts] = useApi<Alert[]>('/alerts', 30000);
  return (
    <MoreMenu
      items={[
        { href: '/appointments', title: 'Appointments', text: 'Ask for a visit or a video consultation.', icon: 'calendar-outline' },
        { href: '/prescriptions', title: 'Prescriptions', text: 'Medicines your doctor issued.', icon: 'medkit-outline' },
        { href: '/alerts', title: 'Medical alerts', text: 'Messages from your doctor that need attention.', icon: 'warning-outline', count: (alerts ?? []).filter((a) => !a.acknowledged_at).length },
        { href: '/reminders', title: 'Medication reminders', text: 'What is due and what is done.', icon: 'alarm-outline' },
        { href: '/assistant', title: 'Word assistant', text: 'Plain explanations of medical words and reports.', icon: 'book-outline' },
        { href: '/notifications', title: 'Notifications', text: 'Everything that happened.', icon: 'notifications-outline', count: notes?.unread },
        { href: '/profile', title: 'Profile', text: 'Your phone number and password.', icon: 'person-outline' },
        { href: '/settings', title: 'Settings', text: 'Theme, server and sign out.', icon: 'settings-outline' },
        { href: '/about', title: 'About', text: 'What the project is and its limits.', icon: 'information-circle-outline' },
      ]}
    />
  );
}
