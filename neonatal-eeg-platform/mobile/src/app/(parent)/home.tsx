import * as React from 'react';

import { Disclaimer } from '@/components/Banner';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/auth/AuthProvider';
import { ParentHome } from '@/features/parent/Parent';

export default function HomeScreen() {
  const { session } = useAuth();
  return (
    <Screen eyebrow="PARENT" title={`Hello, ${(session?.displayName ?? '').replace(/\s*\(.*\)$/, '').split(' ')[0]}`} subtitle="Your baby's care in one place.">
      <Disclaimer text="This app is not an emergency service. Do not wait for a message or a doctor's reply here. If your baby is having a seizure, struggling to breathe, turning blue or cannot be woken, call your local emergency number (112 in India) or go to the nearest hospital now." />
      <ParentHome />
    </Screen>
  );
}
