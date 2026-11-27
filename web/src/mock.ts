// Mock backend for `?mock=1` / VITE_MOCK=1. Fixtures cover every booth + creator state.
//
// Booth slugs:   demo (reviewing v1; reject it and v2 arrives after 3 polls) · changes (waiting) · v2 (version 2 ready)
//                approved (pay step) · free · paid (receipt) · missing (404) · offline (network error)
// Creator pages: ada (full, includes demo reviews) · empty · missing (404) · offline
// Query flags:   &fail=reject|insufficient|settle|network  (pay step)   &bal=0 (wallet has no USDC)   &delay=ms
import { ApiFail } from './api';
import type { BoothPublic, Comment, CreatorPage, PayReceipt, ReviewWithSeed } from './types';

const params = new URLSearchParams(location.search);
export const flag = (k: string) => params.get(k);
const delay = (ms = 350) => new Promise((r) => setTimeout(r, Number(params.get('delay') ?? ms)));

const VIDEO = '/mock/preview.mp4';
const THUMB = '/mock/thumb.jpg';
const MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const ADA_WALLET = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();

const VTT = `WEBVTT

00:00:00.500 --> 00:00:03.000
Most founders

00:00:03.000 --> 00:00:06.000
wait for permission

00:00:06.000 --> 00:00:09.000
I stopped waiting

00:00:09.000 --> 00:00:13.500
and shipped from Lagos
`;

const c = (id: string, versionN: number, tSec: number | null, text: string, resolved = false): Comment =>
  ({ id, versionN, tSec, text, resolved, createdAt: iso(60) });

function base(slug: string, over: Partial<BoothPublic> = {}): BoothPublic {
  return {
    slug,
    creator: { name: 'Ada Okafor', handle: 'ada', initial: 'A', wallet: ADA_WALLET },
    project: { name: 'Founder story', durationSec: 14, aspect: '9:16' },
    version: { n: 1, previewUrl: VIDEO, thumbUrl: THUMB, changesSummary: null, captionsVtt: VTT },
    priceUsd: 120,
    status: 'reviewing',
    comments: [],
    timeline: [
      { label: 'Version 1 sent', at: iso(90), state: 'done' },
      { label: 'Waiting for your review', at: null, state: 'now' },
    ],
    pay: { network: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1', usdcMint: MINT, payTo: ADA_WALLET, amountMicro: '120000000' },
    receipt: null,
    ...over,
  };
}

const receipt = (rating = 5, comment: string | null = 'Clean cut, and the captions were exactly right.'): PayReceipt => ({
  tx: '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW',
  explorerUrl: 'https://explorer.solana.com/tx/5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW?cluster=devnet',
  paidMicro: '120000000',
  creatorReceivedMicro: '120000000',
  rating,
  comment,
  downloadUrl: VIDEO,
});

const changesComments = [c('c1', 1, 4, 'Tighten the intro'), c('c2', 1, null, 'Captions too small')];
const store: Record<string, BoothPublic> = {
  demo: base('demo'),
  changes: base('changes', {
    status: 'changes',
    comments: changesComments,
    timeline: [
      { label: 'Version 1 sent', at: iso(120), state: 'done' },
      { label: 'You rejected it with comments', at: iso(3), state: 'done' },
      { label: 'Ada is revising', at: null, state: 'now' },
      { label: 'Version 2 ready', at: null, state: 'todo' },
    ],
  }),
  v2: base('v2', {
    version: { n: 2, previewUrl: VIDEO, thumbUrl: THUMB, changesSummary: 'Ada trimmed the intro and enlarged the captions.', captionsVtt: VTT },
    comments: changesComments.map((x) => ({ ...x, resolved: true })),
  }),
  approved: base('approved', { status: 'approved' }),
  free: base('free', { status: 'free', priceUsd: 0, pay: null }),
  paid: base('paid', { status: 'paid', receipt: receipt() }),
};
let polls = 0;
let rejectedDemo = false;

export async function getBooth(slug: string): Promise<BoothPublic> {
  await delay(250);
  if (slug === 'offline') throw new ApiFail("Can't reach ChainCut. Check your connection and try again.", 0, 'network', true);
  const b = store[slug];
  if (!b) throw new ApiFail('This link is not valid.', 404, 'not_found');
  if (slug === 'demo' && rejectedDemo && b.status === 'changes') {
    polls++;
    if (polls >= 3) {
      store.demo = base('demo', {
        version: { n: 2, previewUrl: VIDEO, thumbUrl: THUMB, changesSummary: 'Ada trimmed the intro and enlarged the captions.', captionsVtt: VTT },
        comments: b.comments.map((x) => ({ ...x, resolved: true })),
      });
    }
  }
  return structuredClone(store[slug]);
}

export async function rejectBooth(slug: string, comments: { t: number | null; text: string }[]): Promise<BoothPublic> {
  await delay();
  const b = store[slug];
  if (!b) throw new ApiFail('This link is not valid.', 404, 'not_found');
  rejectedDemo = slug === 'demo';
  polls = 0;
  store[slug] = {
    ...b,
    status: 'changes',
    comments: [...b.comments, ...comments.map((x, i) => c(`n${Date.now()}${i}`, b.version.n, x.t, x.text))],
    timeline: [
      { label: `Version ${b.version.n} sent`, at: iso(120), state: 'done' },
      { label: 'You rejected it with comments', at: iso(0), state: 'done' },
      { label: 'Ada is revising', at: null, state: 'now' },
      { label: `Version ${b.version.n + 1} ready`, at: null, state: 'todo' },
    ],
  };
  return structuredClone(store[slug]);
}

export async function approveBooth(slug: string): Promise<BoothPublic> {
  await delay();
  const b = store[slug];
  if (!b) throw new ApiFail('This link is not valid.', 404, 'not_found');
  if (b.status === 'free') store[slug] = { ...b, receipt: receipt(0, null) };
  else store[slug] = { ...b, status: 'approved' };
  return structuredClone(store[slug]);
}

export const mockBalance = (): bigint | null => (flag('bal') === '0' ? 0n : flag('bal') === 'x' ? null : 500_000_000n);

/** Stands in for the whole x402 dance. */
export async function mockPay(
  slug: string,
  body: { rating: number; comment?: string; payerName?: string },
  onSettling: () => void,
): Promise<PayReceipt> {
  await delay(900);
  const fail = flag('fail');
  if (fail === 'reject') throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
  if (fail === 'insufficient') throw new Error('Simulation failed: insufficient funds for transfer');
  if (fail === 'network') throw new Error('Chain solana:devnet is not supported by this account');
  onSettling();
  await delay(2200);
  if (fail === 'settle') throw new Error('Settlement failed: the payment transaction could not be confirmed. Nothing was charged.');
  const r = receipt(body.rating, body.comment?.trim() || null);
  const b = store[slug];
  if (b) store[slug] = { ...b, status: 'paid', receipt: r };
  return r;
}

// ---------- creators ----------
const SIG = (n: number) =>
  Array.from({ length: 88 }, (_, i) => '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[(i * 7 + n * 13 + (i % 5) * n) % 58]).join('');
const R: [number, string, string, string, string, number][] = [
  [5, 'Sent it straight to the whole team.', 'Amara N.', 'Wedding recap', 'Nov 18', 9],
  [4, 'Great timing on the zooms.', 'Tunde A.', 'Podcast intro', 'Nov 14', 13],
  [5, 'Clean cut, and the captions were exactly right.', 'Chidi O.', 'Salon promo', 'Nov 9', 18],
  [5, 'Understood the brief without me explaining it twice.', 'Bola K.', 'Menu reel', 'Nov 3', 24],
  [5, 'The preview was clear, and I paid in a minute.', 'Ife A.', 'Brand reel', 'Oct 19', 40],
  [5, 'Fast turnaround and zero revisions.', 'Kemi S.', 'Real estate tour', 'Oct 8', 50],
  [5, 'My best performing video this quarter.', 'Daniel E.', 'Founder story', 'Sep 30', 60],
  [5, 'Rejected the first cut, she fixed it in an hour.', 'Zainab M.', 'Launch teaser', 'Sep 21', 70],
  [5, 'Captions that actually look designed.', 'Tobi R.', 'Intro reel', 'Sep 6', 80],
  [4, 'Good work, I would have liked a little more music.', 'Seun L.', 'Ad spot', 'Aug 28', 90],
  [5, 'Easy to work with and easy to pay.', 'Grace O.', 'Course promo', 'Aug 15', 100],
  [5, 'Exactly what I asked for.', 'Musa B.', 'Product walkthrough', 'Aug 2', 110],
];
const reviews: ReviewWithSeed[] = R.map(([rating, text, who, project, d, n], i) => ({
  rating, text, payerName: who, payerAddress: SIG(n).slice(0, 44), projectName: project, tx: SIG(n),
  explorerUrl: `https://explorer.solana.com/tx/${SIG(n)}?cluster=devnet`,
  at: new Date(`${d} 2026 12:00`).toISOString(),
  ...(i >= 9 ? { seeded: true } : {}),
}));

const work = [['Founder story', 118], ['Wedding recap', 174], ['Menu reel', 46], ['Launch teaser', 72]].map(([title, durationSec], i) => ({
  title: title as string, durationSec: durationSec as number,
  thumbUrl: i === 0 ? THUMB : '/mock/none.jpg', previewUrl: VIDEO,
}));

export async function getCreator(handle: string): Promise<CreatorPage> {
  await delay(250);
  if (handle === 'offline') throw new ApiFail("Can't reach ChainCut. Check your connection and try again.", 0, 'network', true);
  if (handle === 'empty') {
    return {
      creator: { name: 'Sam Newcomer', handle: 'empty', city: null, bio: null, wallet: ADA_WALLET, initial: 'S' },
      stats: { rating: null, reviews: 0, dist: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }, videosThisMonth: 0, paidOnSolanaPct: 100, turnaroundDays: null },
      work: [], reviews: [], pageUrl: `${location.origin}/r/empty`,
    };
  }
  if (handle !== 'ada') throw new ApiFail('No creator with that handle.', 404, 'not_found');
  const dist = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } as CreatorPage['stats']['dist'];
  reviews.forEach((r) => { dist[String(r.rating) as keyof typeof dist]++; });
  return {
    creator: {
      name: 'Ada Okafor', handle: 'ada', city: 'Lagos', initial: 'A', wallet: ADA_WALLET,
      bio: 'I turn raw talking-head footage into tight, captioned videos for founders and creators. Cut with ChainCut, polished by hand.',
    },
    stats: { rating: 4.9, reviews: reviews.length, dist, videosThisMonth: 14, paidOnSolanaPct: 100, turnaroundDays: 2 },
    work, reviews, pageUrl: `${location.origin}/r/ada`,
  };
}

export async function sendBrief(handle: string): Promise<{ ok: boolean }> {
  await delay();
  if (handle === 'offline') throw new ApiFail("Can't reach ChainCut.", 0, 'network', true);
  return { ok: true };
}
