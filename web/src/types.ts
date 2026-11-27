// Types are shared with the server and app: source of truth is ../../shared/types.ts (see docs/CONTRACT.md).
// Imported through the `@shared` alias (vite.config.ts + tsconfig paths) so there is a single copy.
export type * from '@shared/types';

/** The server may flag demo data on a review. Not in shared/types.ts yet; optional on the wire. */
export type ReviewWithSeed = import('@shared/types').Review & { seeded?: boolean };
