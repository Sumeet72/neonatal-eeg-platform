/** Administrator tabs. */

import * as React from 'react';

import { TabsFor } from '@/components/TabsFor';
import { useApi } from '@/lib/server';
import type { Notifications } from '@/features/types';

export default function AdminLayout() {
  const [notes] = useApi<Notifications>('/notifications', 15000);
  const [data] = useApi<{ users: { role: string; status: string }[] }>('/admin/overview', 30000);
  const waiting = (data?.users ?? []).filter((u) => u.status === 'pending_approval').length;
  return (
    <TabsFor
      role="admin"
      tabs={[
        { name: 'accounts', title: 'Accounts', icon: 'people-outline' },
        { name: 'doctors', title: 'Doctors', icon: 'shield-checkmark-outline', badge: waiting },
        { name: 'research', title: 'Research', icon: 'stats-chart-outline' },
        { name: 'more', title: 'More', icon: 'menu-outline', badge: notes?.unread },
      ]}
      hidden={[]}
    />
  );
}
