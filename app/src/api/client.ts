import * as FS from 'expo-file-system/legacy';
import type { ApiError } from './types';
import { mockRequest, mockUpload } from './mock';

export const MOCK = process.env.EXPO_PUBLIC_MOCK === '1';
export const DEFAULT_API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000';

let baseUrl = DEFAULT_API_URL;
let token: string | null = null;
let reauth: (() => Promise<string | null>) | null = null;

export const getBase = () => baseUrl;
export const setBase = (u: string) => { baseUrl = u.trim().replace(/\/+$/, ''); };
export const setToken = (t: string | null) => { token = t; };
export const getToken = () => token;
export const setReauth = (fn: (() => Promise<string | null>) | null) => { reauth = fn; };

export class ApiErr extends Error {
  code: string; status: number;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

/** Turn a root-relative file URL into an absolute one. */
export const abs = (u: string | null | undefined): string | null => {
  if (!u) return null;
  if (/^https?:\/\//.test(u)) return u;
  return baseUrl + (u.startsWith('/') ? '' : '/') + u;
};

async function errFrom(res: Response): Promise<ApiErr> {
  let code = 'http_' + res.status, msg = `Request failed (${res.status})`;
  try {
    const j = (await res.json()) as ApiError;
    if (j?.error) { code = j.error.code; msg = j.error.message; }
  } catch { /* not json */ }
  return new ApiErr(res.status, code, msg);
}

export async function api<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  if (MOCK) return mockRequest(method, path, body) as Promise<T>;
  const auth = opts.auth !== false;
  const run = async (): Promise<Response> => fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let res: Response;
  try { res = await run(); } catch { throw new ApiErr(0, 'network', 'Cannot reach the ChainCut server. Check your connection or the server URL.'); }
  if (res.status === 401 && auth && reauth) {
    const t = await reauth();
    if (t) { token = t; res = await run(); }
  }
  if (!res.ok) throw await errFrom(res);
  return (await res.json()) as T;
}

export const authHeaders = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

/** Multipart upload with progress (expo-file-system legacy upload task). */
export async function uploadFile<T = any>(path: string, fileUri: string, fields: Record<string, string>, onProgress?: (p: number) => void, mimeType?: string): Promise<T> {
  if (MOCK) return mockUpload(path, fields, onProgress) as Promise<T>;
  const task = FS.createUploadTask(baseUrl + path, fileUri, {
    httpMethod: 'POST',
    uploadType: FS.FileSystemUploadType.MULTIPART,
    fieldName: 'file',
    mimeType,
    parameters: fields,
    headers: authHeaders(),
  }, (p) => { if (p.totalBytesExpectedToSend > 0) onProgress?.(p.totalBytesSent / p.totalBytesExpectedToSend); });
  const res = await task.uploadAsync();
  if (!res) throw new ApiErr(0, 'upload_cancelled', 'Upload was cancelled');
  if (res.status === 401 && reauth) {
    const t = await reauth();
    if (t) { token = t; return uploadFile(path, fileUri, fields, onProgress, mimeType); }
  }
  if (res.status < 200 || res.status >= 300) {
    let msg = `Upload failed (${res.status})`, code = 'upload_failed';
    try { const j = JSON.parse(res.body) as ApiError; if (j.error) { msg = j.error.message; code = j.error.code; } } catch { /* ignore */ }
    throw new ApiErr(res.status, code, msg);
  }
  onProgress?.(1);
  return JSON.parse(res.body) as T;
}
