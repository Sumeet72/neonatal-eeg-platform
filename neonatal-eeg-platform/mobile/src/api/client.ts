/**
 * Connection to the NeuroAI v4 server (FastAPI, the same server as the website).
 *
 * The server address and the sign-in token are kept in SecureStore on the phone.
 * Every request carries the token; a 401 answer signs the app out.
 */

import { Platform } from 'react-native';

import { getPreference, removePreference, setPreference } from '@/storage/preferences';

const SERVER_KEY = 'server';
const TOKEN_KEY = 'token';

let server: string | null = null;
let token: string | null = null;
let onSignedOut: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  /** For example 'pending_email' or 'pending_approval' at sign-in. */
  code?: string;
  /** Field name → message, from the server's form checks. */
  fields?: Record<string, string>;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.status = status;
    const detail = (body as { detail?: unknown } | null)?.detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail) && 'code' in detail) {
      this.code = String((detail as { code: unknown }).code);
    }
    if (Array.isArray(detail)) {
      this.fields = Object.fromEntries(
        detail.map((d: { loc?: unknown[]; msg?: string }) => [String(d.loc?.[d.loc.length - 1] ?? ''), String(d.msg ?? '')]),
      );
    }
  }
}

/** "192.168.1.5:8000" → "http://192.168.1.5:8000" */
export function normaliseServer(address: string): string {
  let value = address.trim().replace(/\/+$/, '');
  if (!value) throw new Error('Enter the server address shown in the START window.');
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  if (!/^https?:\/\/[^/\s]+$/i.test(value)) {
    throw new Error('Enter only the address, for example 192.168.1.5:8000.');
  }
  return value;
}

export async function loadConnection(): Promise<{ server: string | null; token: string | null }> {
  server = await getPreference(SERVER_KEY);
  token = await getPreference(TOKEN_KEY);
  return { server, token };
}

export async function saveConnection(nextServer: string, nextToken: string): Promise<void> {
  server = nextServer;
  token = nextToken;
  await setPreference(SERVER_KEY, nextServer);
  await setPreference(TOKEN_KEY, nextToken);
}

/** Forgets the token but keeps the server address for the next sign-in. */
export async function clearToken(): Promise<void> {
  token = null;
  await removePreference(TOKEN_KEY);
}

export async function savedServer(): Promise<string | null> {
  return server ?? (await getPreference(SERVER_KEY));
}

export function currentServer(): string | null {
  return server;
}

export function authHeader(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function setSignedOutHandler(handler: (() => void) | null): void {
  onSignedOut = handler;
}

function messageFrom(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object' && 'message' in detail) {
    return String((detail as { message: unknown }).message);
  }
  if (Array.isArray(detail) && detail[0]?.msg) {
    return detail.map((d: { msg?: string }) => String(d.msg ?? '').replace(/^Value error, /, '')).join(' ');
  }
  return `The server answered with error ${status}.`;
}

export async function api<T>(
  path: string,
  options: { method?: string; json?: unknown; base?: string; quiet401?: boolean } = {},
): Promise<T> {
  const base = options.base ?? server;
  if (!base) throw new ApiError('No server is connected. Sign in again.', 0);
  let response: Response;
  try {
    response = await fetch(`${base}/api${path}`, {
      method: options.method ?? (options.json === undefined ? 'GET' : 'POST'),
      headers: {
        Accept: 'application/json',
        ...(options.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...authHeader(),
      },
      body: options.json === undefined ? undefined : JSON.stringify(options.json),
    });
  } catch {
    throw new ApiError(
      `Cannot reach ${base}. Check that the laptop shows "Server for the phone app" in the START window and that the phone and laptop use the same Wi-Fi.`,
      0,
    );
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (response.status === 401 && !options.quiet401) {
    await clearToken();
    onSignedOut?.();
  }
  if (!response.ok) throw new ApiError(messageFrom(body, response.status), response.status, body);
  return body as T;
}

/** Uploads a file with progress. Uses XMLHttpRequest because fetch has no upload progress. */
export function uploadFile<T>(
  path: string,
  fields: Record<string, string>,
  file: { uri: string; name: string; webFile?: File },
  onProgress: (share: number) => void,
): { promise: Promise<T>; cancel: () => void } {
  const request = new XMLHttpRequest();
  const promise = new Promise<T>((resolve, reject) => {
    if (!server) {
      reject(new ApiError('No server is connected. Sign in again.', 0));
      return;
    }
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    if (Platform.OS === 'web' && file.webFile) {
      form.append('file', file.webFile, file.name);
    } else {
      // React Native's FormData accepts { uri, name, type } for a local file.
      form.append('file', { uri: file.uri, name: file.name, type: 'application/octet-stream' } as unknown as Blob);
    }
    request.open('POST', `${server}/api${path}`);
    Object.entries(authHeader()).forEach(([key, value]) => request.setRequestHeader(key, value));
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      let body: unknown = null;
      try {
        body = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        body = null;
      }
      if (request.status >= 200 && request.status < 300) resolve(body as T);
      else reject(new ApiError(messageFrom(body, request.status), request.status));
    };
    request.onerror = () => reject(new ApiError('The upload failed. Check the Wi-Fi connection.', 0));
    request.onabort = () => reject(new ApiError('Upload cancelled.', 0));
    request.send(form);
  });
  return { promise, cancel: () => request.abort() };
}

/** Downloads a file (for example a report PDF) as a base64 data URI. */
export async function downloadDataUri(path: string): Promise<string> {
  if (!server) throw new ApiError('No server is connected. Sign in again.', 0);
  const response = await fetch(`${server}/api${path}`, { headers: authHeader() });
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw new ApiError(messageFrom(body, response.status), response.status);
  }
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).replace(/^data:[^;]*;/, 'data:application/pdf;'));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(blob);
  });
}

/** Web preview only: opens a server PDF in a new browser tab. */
export async function openPdfInBrowser(path: string): Promise<void> {
  if (!server) throw new ApiError('No server is connected. Sign in again.', 0);
  const response = await fetch(`${server}/api${path}`, { headers: authHeader() });
  if (!response.ok) throw new ApiError(`The server answered with error ${response.status}.`, response.status);
  const url = URL.createObjectURL(await response.blob());
  window.open(url, '_blank');
}

/** A picked file: a phone file (uri) or, in the web preview, a browser File. */
export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string;
  webFile?: File;
}

/** Sends a form with text fields and at most one file (messages, documents). */
export async function postForm<T>(path: string, fields: Record<string, string>, file?: PickedFile | null): Promise<T> {
  if (!server) throw new ApiError('No server is connected. Sign in again.', 0);
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  if (file) {
    if (Platform.OS === 'web' && file.webFile) form.append('file', file.webFile, file.name);
    else form.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob);
  }
  let response: Response;
  try {
    response = await fetch(`${server}/api${path}`, { method: 'POST', headers: { Accept: 'application/json', ...authHeader() }, body: form });
  } catch {
    throw new ApiError('The file could not be sent. Check the Wi-Fi connection.', 0);
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) throw new ApiError(messageFrom(body, response.status), response.status, body);
  return body as T;
}

/**
 * Opens a file from the server (PDF, picture, CSV). On the phone it is saved to the
 * app's cache and handed to Android's "open with" sheet; in the web preview it opens
 * in a new tab.
 */
export async function openServerFile(path: string, filename: string, mimeType = 'application/pdf'): Promise<void> {
  if (!server) throw new ApiError('No server is connected. Sign in again.', 0);
  if (Platform.OS === 'web') {
    const response = await fetch(`${server}/api${path}`, { headers: authHeader() });
    if (!response.ok) {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      throw new ApiError(messageFrom(body, response.status), response.status, body);
    }
    const url = URL.createObjectURL(await response.blob());
    window.open(url, '_blank');
    return;
  }
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const safe = filename.replace(/[^A-Za-z0-9._-]+/g, '_') || 'file';
  const target = new File(Paths.cache, safe);
  if (target.exists) target.delete();
  let saved;
  try {
    saved = await File.downloadFileAsync(`${server}/api${path}`, target, { headers: authHeader(), idempotent: true });
  } catch (cause) {
    throw new ApiError(`The file could not be downloaded (${(cause as Error).message}).`, 0);
  }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError('This phone cannot open files from the app.', 0);
  await Sharing.shareAsync(saved.uri, { mimeType, dialogTitle: filename });
}
