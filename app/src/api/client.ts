import * as FS from 'expo-file-system/legacy';
import { File as FsFile, FileMode } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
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

/**
 * Upload a large clip in pieces. Cloudflare quick tunnels cap a single request at 100 MB and long single
 * uploads are fragile on mobile data, so the file goes up in chunks at explicit byte offsets. A failed chunk is
 * retried; if the server already has more bytes (an earlier attempt landed), the upload resumes from there.
 * Small files, and any file we can't open for reading, use the single multipart upload.
 */
export async function uploadClip<T = any>(projectId: string, fileUri: string, fields: Record<string, string>, onProgress?: (p: number) => void, mimeType = 'video/mp4'): Promise<T> {
  const path = `/api/projects/${projectId}/clips`;
  if (MOCK) return mockUpload(path, fields, onProgress) as Promise<T>;
  let handle: ReturnType<InstanceType<typeof FsFile>['open']> | null = null;
  try { handle = new FsFile(fileUri).open(FileMode.ReadOnly); } catch { handle = null; }
  const size = handle?.size ?? 0;
  if (!handle || size <= CHUNKED_MIN) { try { handle?.close(); } catch { /* ignore */ } return uploadFile<T>(path, fileUri, fields, onProgress, mimeType); }
  try {
    const name = fields.name || fileUri.split('/').pop() || 'clip.mp4';
    const start = await api<{ uploadId: string; chunkSize: number; received: number }>('POST', `/api/projects/${projectId}/uploads`, { size, name, mimeType });
    const base = `/api/projects/${projectId}/uploads/${start.uploadId}`;
    const chunk = Math.min(start.chunkSize || 8 * 1024 * 1024, 8 * 1024 * 1024);
    let offset = start.received ?? 0;
    while (offset < size) {
      handle.offset = offset;
      const bytes = await handle.readBytes(Math.min(chunk, size - offset));
      if (!bytes.length) throw new ApiErr(0, 'read_failed', 'Could not read the video file');
      offset = await putChunk(base, offset, bytes);
      onProgress?.(Math.min(0.99, offset / size));
    }
    const out = await api<T>('POST', `${base}/complete`, fields);
    onProgress?.(1);
    return out;
  } finally { try { handle.close(); } catch { /* ignore */ } }
}

const CHUNKED_MIN = 8 * 1024 * 1024;

/** PUT one chunk with retries. Returns the server's received byte count (where the next chunk starts). */
async function putChunk(base: string, offset: number, bytes: Uint8Array<ArrayBuffer>): Promise<number> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 90_000);
    try {
      const res = await expoFetch(`${baseUrl}${base}?offset=${offset}`, {
        method: 'PUT', body: bytes, signal: ctl.signal,
        headers: { 'content-type': 'application/octet-stream', ...authHeaders() },
      });
      if (res.status === 401 && reauth) { const t = await reauth(); if (t) token = t; continue; }
      if (res.status === 409) {
        // The server has a different number of bytes than we think (e.g. a "failed" chunk actually landed). Resume.
        const st = await api<{ received: number }>('GET', base);
        return st.received;
      }
      if (!res.ok) {
        let msg = `Upload failed (${res.status})`, code = 'upload_failed';
        try { const j = (await res.json()) as ApiError; if (j.error) { msg = j.error.message; code = j.error.code; } } catch { /* ignore */ }
        if (res.status >= 400 && res.status < 500) throw new ApiErr(res.status, code, msg); // not retryable
        lastErr = new ApiErr(res.status, code, msg); continue;
      }
      return ((await res.json()) as { received: number }).received;
    } catch (e) {
      if (e instanceof ApiErr && e.status >= 400 && e.status < 500) throw e;
      lastErr = e;
    } finally { clearTimeout(timer); }
  }
  throw lastErr instanceof ApiErr ? lastErr : new ApiErr(0, 'network', 'Upload kept failing. Check your connection and try again; it will resume where it stopped.');
}
