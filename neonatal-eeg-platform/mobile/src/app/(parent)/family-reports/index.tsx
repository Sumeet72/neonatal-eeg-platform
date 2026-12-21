import * as React from 'react';

import { Screen } from '@/components/Screen';
import { FamilyReports } from '@/features/parent/Parent';

export default function FamilyReportsScreen() {
  return (
    <Screen eyebrow="EEG REPORTS" title="Reports" subtitle="Reports your doctor approved, and your own documents.">
      <FamilyReports />
    </Screen>
  );
}
