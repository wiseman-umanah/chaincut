import type { ProjectSummary } from '../api/types';
import { C } from '../ui/theme';

export function pStatus(p: ProjectSummary): string {
  if (p.status === 'draft') return 'Draft';
  if (p.status === 'processing') return 'Editing';
  switch (p.shareStatus) {
    case null: return 'Ready';
    case 'paid': return 'Paid';
    case 'free': return 'Shared free';
    case 'changes': return 'Changes asked';
    default: return 'In review';
  }
}
export function pTint(p: ProjectSummary): string {
  const s = pStatus(p);
  return s === 'Changes asked' ? C.ink : s === 'Paid' ? C.a2 : s === 'In review' || s === 'Editing' ? C.a1 : C.fill2;
}
export const seedOf = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h) % 50; };
