import * as React from 'react';

import { Screen } from '@/components/Screen';
import { Research } from '@/features/admin/Admin';

export default function ResearchScreen() {
  return (
    <Screen eyebrow="ADMINISTRATION" title="Research dashboard" subtitle="How well the seizure model did in testing.">
      <Research />
    </Screen>
  );
}
