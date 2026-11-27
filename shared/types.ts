// ChainCut API types. Pure types only — no runtime imports — so server, app and web can all import or copy it.
// Keep in sync with docs/CONTRACT.md.

export type Iso = string;
export type Micro = string; // atomic micro-USDC as a decimal string, e.g. "3500000" = $3.50

export interface ApiError { error: { code: string; message: string } }

export interface AppConfig {
  network: 'solana-devnet';
  caip2: string;
  rpcUrl: string;
  usdcMint: string;
  treasury: string;          // receives edit + plan fees
  feePayer: string;          // facilitator address that pays tx fees
  editPriceUsd: number;      // e.g. 3.5
  monthlyPriceUsd: number;   // e.g. 15
  maxInputSec: number;       // 600
  maxOutputSec: number;      // 180
  publicUrl: string;         // base for share links
  features: { transcription: boolean; llm: boolean; music: boolean; welcomeGrant: boolean };
}

export interface User {
  id: string;
  wallet: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
  handle: string;
  city: string | null;
  bio: string | null;
  plan: 'per_video' | 'monthly';
  planRenewsAt: Iso | null;
  welcomeGranted: boolean;
  createdAt: Iso;
}

export interface Me {
  user: User;
  stats: {
    projects: number;
    rating: number | null;   // average, 1 decimal
    reviews: number;
    earnedThisMonthUsd: number;
    earnedThisWeekUsd: number;
    boothReviewing: number;  // shares with status reviewing
  };
  attention: { projectId: string; projectName: string; clientName: string; open: number; total: number } | null; // "needs changes" notice
}

export type ProjectStatus = 'draft' | 'processing' | 'done';
export type ShareStatus = 'reviewing' | 'changes' | 'approved' | 'paid' | 'free';

export interface Extras {
  audio?: { mood: 'Uplifting' | 'Calm' | 'Cinematic' | 'Punchy' | 'None'; sfx: boolean };
  look?: { strength: number };
  effects?: { zoom: boolean; push: boolean; shake: boolean; dissolve: boolean; grain: boolean; density: 'Low' | 'Medium' | 'High' };
  stickers?: { auto: boolean; tags: string[] };
  note?: { text: string };
  captions?: { position: 'low' | 'middle' | 'high'; size: 'normal' | 'big' };
  music?: { volume: number };
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  durationSec: number | null;   // latest version output duration
  thumbUrl: string | null;
  shareStatus: ShareStatus | null;
  priceUsd: number | null;
  updatedAt: Iso;
  createdAt: Iso;
}

export interface Clip { id: string; kind: 'video' | 'photo'; name: string; durationSec: number; position: number; thumbUrl: string | null }
export interface Asset { id: string; kind: 'audio' | 'lut' | 'look_ref' | 'sticker'; name: string; url: string }

export interface Version {
  n: number;
  videoUrl: string;      // full quality, creator only
  previewUrl: string;    // 480p watermarked
  thumbUrl: string;
  srtUrl: string | null;
  durationSec: number;
  changesSummary: string | null;
  createdAt: Iso;
}

export type JobStage = 'queued' | 'listening' | 'deciding' | 'cutting' | 'done' | 'error';
export interface JobStatus {
  id: string;
  projectId: string | null;
  kind: 'render' | 'revise' | 'api';
  stage: JobStage;
  progress: number;                 // 0-100
  stageProgress: [number, number, number];
  versionN: number | null;
  error: string | null;
  paymentTx: string | null;
}

export interface Comment { id: string; versionN: number; tSec: number | null; text: string; resolved: boolean; createdAt: Iso }

export interface Share {
  id: string;
  slug: string;
  url: string;          // `${publicUrl}/b/${slug}`
  priceUsd: number;     // 0 = free
  status: ShareStatus;
  versionN: number;
  round: number;
  clientName: string | null;   // payer/rejecter name if known
  updatedAt: Iso;
}

export interface ProjectDetail {
  project: ProjectSummary;
  clips: Clip[];
  assets: Asset[];
  extras: Extras;
  inputSec: number;
  versions: Version[];
  job: JobStatus | null;        // latest running/finished job
  share: Share | null;
  comments: Comment[];          // all client comments, newest version first
  clientNote: string | null;    // general note from the last rejection
}

export interface Booth {
  stats: { reviewing: number; pendingUsd: number; paidUsd: number };
  items: (Share & { projectId: string; projectName: string; thumbUrl: string | null })[];
}

export interface Activity {
  kind: 'client' | 'edit' | 'plan' | 'welcome' | 'send' | 'receive' | 'api';
  label: string;              // "Paid by Chidi O." / "Founder story edit" / "Sent to 9xQ…"
  amountMicro: Micro | null;  // USDC; signed: negative = out
  lamports: string | null;    // SOL; signed
  asset: 'USDC' | 'SOL';
  tx: string | null;
  at: Iso;
}

export interface WalletInfo {
  address: string;
  usdcMicro: Micro;
  solLamports: string;
  usd: number;                // usdc + sol*solUsd (solUsd from SOL_USD env, default 150)
  solUsd: number;
  activity: Activity[];
}

export interface Finance {
  period: 'm0' | 'm1' | 'm3';
  earnedUsd: number;
  paidIn: { asset: 'USDC'; usd: number }[];
  bars: { label: string; usd: number }[];
  transactions: { title: string; who: string | null; at: Iso; usd: number; asset: 'USDC' | 'SOL'; tx: string | null }[];
}

export interface Review {
  rating: number;
  text: string;
  payerName: string | null;
  payerAddress: string;
  projectName: string;
  tx: string;
  explorerUrl: string;
  at: Iso;
  seeded?: boolean;     // true = demo data with a fake tx string; never show as on-chain verified
  verified?: boolean;   // only present with ?verify=1: memo and tx were re-checked on-chain
}

export interface CreatorPage {
  creator: { name: string; handle: string; city: string | null; bio: string | null; wallet: string; initial: string };
  stats: { rating: number | null; reviews: number; dist: Record<'1' | '2' | '3' | '4' | '5', number>; videosThisMonth: number; paidOnSolanaPct: number; turnaroundDays: number | null };
  work: { title: string; durationSec: number; thumbUrl: string; previewUrl: string }[];
  reviews: Review[];
  pageUrl: string;
}

export interface BoothPublic {
  slug: string;
  creator: { name: string; handle: string; initial: string; wallet: string };
  project: { name: string; durationSec: number; aspect: '9:16' };
  version: { n: number; previewUrl: string; thumbUrl: string; changesSummary: string | null; captionsVtt: string | null /* signed URL of the .vtt file */ };
  priceUsd: number;
  status: ShareStatus;
  comments: Comment[];
  timeline: { label: string; at: Iso | null; state: 'done' | 'now' | 'todo' }[];
  pay: { network: string; usdcMint: string; payTo: string; amountMicro: Micro } | null; // null when free
  receipt: PayReceipt | null; // present once paid
  creatorNote?: string | null;  // note the creator attached when sending this version
  downloadUrl?: string | null;  // only for free shares (status 'free'): signed full-quality download
}

export interface PayReceipt {
  tx: string;
  explorerUrl: string;
  paidMicro: Micro;
  creatorReceivedMicro: Micro;
  rating: number;
  comment: string | null;
  downloadUrl: string;         // full quality, signed
}
