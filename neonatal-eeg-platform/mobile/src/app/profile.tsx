import * as React from 'react';

import { NeedsServer } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { ProfileForm } from '@/features/shared/Account';
import { useDataSource } from '@/hooks/useDataSource';

export default function ProfileScreen() {
  const live = useDataSource() === 'live';
  return (
    <Screen showBack eyebrow="PROFILE" title="Profile">
      {live ? <ProfileForm /> : <NeedsServer />}
    </Screen>
  );
}
