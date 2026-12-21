/**
 * Data-source switch.
 *
 * 'mock' — the labelled demonstration data in '@/data/mock' (no server needed).
 * 'live' — the NeuroAI v4 server, after a real doctor sign-in.
 *
 * The auth provider sets the source when a session starts or ends; repositories
 * read it on every call.
 */

export type DataSource = 'mock' | 'live';

let current: DataSource = 'mock';
const listeners = new Set<(source: DataSource) => void>();

export function getDataSource(): DataSource {
  return current;
}

export function setDataSource(source: DataSource): void {
  current = source;
  listeners.forEach((listener) => listener(source));
}

export function subscribeDataSource(listener: (source: DataSource) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dataSourceDescription(source: DataSource): string {
  return source === 'live'
    ? 'Live data from the NeuroAI server on your laptop: real patients, recordings, analyses and reports of the signed-in doctor.'
    : 'Demonstration data only. No server is contacted and no network requests are made.';
}
