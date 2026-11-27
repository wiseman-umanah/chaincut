import type { BoothPublic, CreatorPage } from './types';

/** Mock mode: `?mock=1` in the URL (remembered for the tab) or VITE_MOCK=1 at build/dev time. */
function detectMock(): boolean {
  if (import.meta.env.VITE_MOCK === '1') return true;
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('mock') === '1') { sessionStorage.setItem('cc-mock', '1'); return true; }
    if (q.get('mock') === '0') { sessionStorage.removeItem('cc-mock'); return false; }
    return sessionStorage.getItem('cc-mock') === '1';
  } catch {
    return new URLSearchParams(location.search).get('mock') === '1';
  }
}
export const MOCK = detectMock();

export class ApiFail extends Error {
  status: number;
  code: string;
  /** true when the request never reached the server */
  offline: boolean;
  constructor(message: string, status = 0, code = 'error', offline = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.offline = offline;
  }
}

export async function http<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
    });
  } catch {
    throw new ApiFail("Can't reach ChainCut. Check your connection and try again.", 0, 'network', true);
  }
  if (!res.ok) {
    let message = `Something went wrong (HTTP ${res.status}).`;
    let code = 'error';
    try {
      const j = (await res.json()) as { error?: { code?: string; message?: string } };
      if (j.error?.message) message = j.error.message;
      if (j.error?.code) code = j.error.code;
    } catch { /* non-JSON */ }
    if (res.status === 404 && code === 'error') code = 'not_found';
    throw new ApiFail(message, res.status, code);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;
const mock = () => import('./mock');

export const getBooth = (slug: string): Promise<BoothPublic> =>
  MOCK ? mock().then((m) => m.getBooth(slug)) : http(`/api/public/booth/${enc(slug)}`);

export const rejectBooth = (slug: string, comments: { t: number | null; text: string }[]): Promise<BoothPublic> =>
  MOCK ? mock().then((m) => m.rejectBooth(slug, comments))
    : http(`/api/public/booth/${enc(slug)}/reject`, { method: 'POST', body: JSON.stringify({ comments }) });

export const approveBooth = (slug: string): Promise<BoothPublic> =>
  MOCK ? mock().then((m) => m.approveBooth(slug))
    : http(`/api/public/booth/${enc(slug)}/approve`, { method: 'POST', body: '{}' });

export const getCreator = (handle: string): Promise<CreatorPage> =>
  MOCK ? mock().then((m) => m.getCreator(handle)) : http(`/api/public/creators/${enc(handle)}`);

export const sendBrief = (handle: string, body: { name: string; email: string; what: string; budget?: string }): Promise<{ ok: boolean }> =>
  MOCK ? mock().then((m) => m.sendBrief(handle)) : http(`/api/public/creators/${enc(handle)}/brief`, { method: 'POST', body: JSON.stringify(body) });

export const payUrl = (slug: string) => `/api/public/booth/${enc(slug)}/pay`;

/** Best-effort devnet RPC url from the server config (falls back to the public devnet endpoint). */
export async function getRpcUrl(): Promise<string | undefined> {
  if (MOCK) return undefined;
  try { return (await http<{ rpcUrl?: string }>('/api/config')).rpcUrl || undefined; } catch { return undefined; }
}
