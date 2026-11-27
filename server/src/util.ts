import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response, NextFunction } from 'express';

export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const bad = (code: string, msg: string) => new ApiErr(400, code, msg);
export const notFound = (what = 'Not found') => new ApiErr(404, 'not_found', what);

const ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export function nid(len = 12): string {
  const b = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[b[i] % ALPHA.length];
  return s;
}
export function slug6(): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.randomBytes(6);
  let s = '';
  for (let i = 0; i < 6; i++) s += a[b[i] % a.length];
  return s;
}
export const nowIso = () => new Date().toISOString();

/** Per-request context so file URLs can be absolute without threading req everywhere. */
export const als = new AsyncLocalStorage<{ base: string }>();
export function requestBase(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.headers.host;
  return `${proto}://${host}`;
}
export const ctxMiddleware = (req: Request, _res: Response, next: NextFunction) => {
  als.run({ base: requestBase(req) }, next);
};
export const currentBase = () => als.getStore()?.base ?? '';

export function parseJson<T>(s: unknown, d: T): T {
  if (typeof s !== 'string' || !s) return d;
  try { return JSON.parse(s) as T; } catch { return d; }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
export const round1 = (n: number) => Math.round(n * 10) / 10;
export function str(v: unknown, max = 2000): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
