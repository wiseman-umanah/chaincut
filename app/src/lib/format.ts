export const fmt = (s: number) => { s = Math.round(s); const m = Math.floor(s / 60), r = s % 60; return `${m}:${r < 10 ? '0' : ''}${r}`; };
export const money = (n: number, d = 2) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const moneyC = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : money(n, 0));
export const shortAddr = (a: string, h = 4, t = 4) => (a.length > h + t + 1 ? `${a.slice(0, h)}…${a.slice(-t)}` : a);
export function whenLabel(iso: string): string {
  const d = new Date(iso).getTime(); if (isNaN(d)) return '';
  const days = Math.floor((Date.now() - d) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return '1 week ago';
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
export const dateShort = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const microToUsd = (m: string | bigint) => Number(BigInt(m)) / 1e6;
export const lamportsToSol = (l: string | bigint) => Number(BigInt(l)) / 1e9;
