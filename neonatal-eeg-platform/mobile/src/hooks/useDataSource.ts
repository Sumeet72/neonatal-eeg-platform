import * as React from 'react';

import { DataSource, getDataSource, subscribeDataSource } from '@/data/source';

/** The current data source ('mock' or 'live'); screens re-render when it changes. */
export function useDataSource(): DataSource {
  return React.useSyncExternalStore(subscribeDataSource, getDataSource, getDataSource);
}
