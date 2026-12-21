/**
 * Small helpers shared by the server-connected screens: loading with polling,
 * running an action with busy and error state, confirmation dialogs and dates.
 */

import * as React from 'react';
import { Alert, Platform } from 'react-native';

import { api } from '@/api/client';

/** Loads `path` (or nothing when null) and reloads every `everyMs` milliseconds. */
export function useApi<T>(path: string | null, everyMs = 0): [T | null, string | null, () => void] {
  const [state, setState] = React.useState<{ path: string | null; data: T | null; error: string | null }>({
    path: null,
    data: null,
    error: null,
  });
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    const load = () =>
      api<T>(path)
        .then((data) => alive && setState({ path, data, error: null }))
        .catch((e: Error) => alive && setState((s) => ({ path, data: s.path === path ? s.data : null, error: e.message })));
    load();
    const timer = everyMs ? setInterval(load, everyMs) : null;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [path, everyMs, tick]);

  const reload = React.useCallback(() => setTick((t) => t + 1), []);
  const fresh = state.path === path;
  return [fresh ? state.data : null, fresh ? state.error : null, reload];
}

export interface Action {
  busy: boolean;
  error: string;
  done: string;
  fields: Record<string, string>;
  run: (task: () => Promise<unknown>, success?: string) => Promise<boolean>;
  clear: () => void;
}

/** Runs one server action at a time and keeps its result message for the screen. */
export function useAction(): Action {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [done, setDone] = React.useState('');
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const run = React.useCallback(async (task: () => Promise<unknown>, success = '') => {
    setBusy(true);
    setError('');
    setDone('');
    setFields({});
    try {
      const result = await task();
      if (result === false) return false;
      setDone(success);
      return true;
    } catch (e) {
      const cause = e as Error & { fields?: Record<string, string> };
      setError(cause.message || 'Something went wrong.');
      setFields(cause.fields ?? {});
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const clear = React.useCallback(() => {
    setError('');
    setDone('');
    setFields({});
  }, []);
  return { busy, error, done, fields, run, clear };
}

/** Asks before a step that cannot be undone. Resolves true when the person agrees. */
export function ask(title: string, text: string, action: string, danger = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${text}`));
  return new Promise((resolve) =>
    Alert.alert(title, text, [
      { text: 'Back', style: 'cancel', onPress: () => resolve(false) },
      { text: action, style: danger ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}

const pad = (v: number) => String(v).padStart(2, '0');

/** "21 Dec 2026, 6:05 pm" */
export function at(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "21 Dec 2026" for a plain date such as 2026-12-21. */
export function day(value?: string | null): string {
  if (!value) return '';
  const d = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Today as YYYY-MM-DD in the phone's time zone. */
export function today(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 600 → "0:10:00" */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

export const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
