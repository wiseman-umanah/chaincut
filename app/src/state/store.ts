import { useSyncExternalStore } from 'react';
import type { AppConfig, JobStatus, Me, ProjectSummary, WalletInfo } from '../api/types';
import { Draft, emptyDraft } from '../lib/db';

export type Onboarding = 'none' | 'otp' | 'setup' | 'passcode' | 'ready' | 'done';

export interface JobTrack {
  projectId: string | null;
  projectName: string;
  subtitle: string;
  phase: 'uploading' | 'paying' | 'running' | 'done' | 'error';
  uploadPct: number;          // 0-100
  uploadLabel: string;
  status: JobStatus | null;
  error: string | null;
  paymentTx: string | null;
  kind: 'render' | 'revise' | 'fixes';
}

export interface Gate {
  title: string; rows: [string, string][]; cta?: string;
  resolve: (ok: boolean) => void;
}

export interface AppState {
  booted: boolean;
  apiUrl: string;
  config: AppConfig | null;
  me: Me | null;
  wallet: WalletInfo | null;
  address: string | null;
  authed: boolean;
  onboarding: Onboarding;
  email: string | null;
  projects: ProjectSummary[];
  draft: Draft;
  job: JobTrack | null;
  faceOn: boolean;
  notifOn: boolean;
  toast: string | null;
  gate: Gate | null;
  pendingMnemonic: string | null; // shown once on the backup screen
}

const initial: AppState = {
  booted: false, apiUrl: '', config: null, me: null, wallet: null, address: null, authed: false, onboarding: 'none', email: null,
  projects: [], draft: emptyDraft(), job: null, faceOn: false, notifOn: true, toast: null, gate: null, pendingMnemonic: null,
};

let state: AppState = initial;
const subs = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useApp<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(initial));
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  setState({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setState({ toast: null }), 2300);
}

/** Ask for passcode / biometrics. Resolves true when the user confirmed. */
export function confirmAction(g: Omit<Gate, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => setState({ gate: { ...g, resolve: (ok) => { setState({ gate: null }); resolve(ok); } } }));
}
