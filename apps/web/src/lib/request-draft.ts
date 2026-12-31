// Offline-first request drafts (spec test 10). Pure logic: storage and network are injected, so it is testable
// without a browser. Only the draft being edited is kept, on the user's own device, and removed once sent.
// Nothing secret goes here (no tokens); addresses are the user's own and are cleared on logout.

import type { CargoPurpose, RequestDraftInput } from '@alocamio/shared';

export const DRAFT_KEY = 'ac_request_draft_v1';

export interface LocalDraft {
  /** Server id once the draft has been created there. */
  requestId: string | null;
  draft: RequestDraftInput;
  step: number;
  /** True while the device has changes the server has not received. */
  dirty: boolean;
  /** What the customer said they want to move, kept until a first line of cargo says it. */
  purpose?: CargoPurpose;
  updatedAt: string;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DraftTransport {
  create(draft: RequestDraftInput): Promise<{ id: string }>;
  replace(id: string, draft: RequestDraftInput): Promise<{ id: string }>;
}

export type SyncResult = { ok: true; local: LocalDraft } | { ok: false; offline: boolean; error: unknown; local: LocalDraft };

export function readDraft(store: KeyValueStore): LocalDraft | null {
  try {
    const raw = store.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalDraft;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.draft !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeDraft(store: KeyValueStore, local: Omit<LocalDraft, 'updatedAt'>, now = new Date()): LocalDraft {
  const value: LocalDraft = { ...local, updatedAt: now.toISOString() };
  try {
    store.setItem(DRAFT_KEY, JSON.stringify(value));
  } catch {
    // Storage full or disabled (private mode): the in-memory draft still works while the page is open.
  }
  return value;
}

export function clearDraft(store: KeyValueStore): void {
  try {
    store.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Sends the local draft to the server (create the first time, then replace). On success the local copy is marked clean
 * and keeps the server id; on a network failure it stays dirty so it can be retried when the device is back online.
 */
export async function syncDraft(
  store: KeyValueStore,
  local: LocalDraft,
  transport: DraftTransport,
  isNetworkError: (e: unknown) => boolean,
): Promise<SyncResult> {
  try {
    const saved = local.requestId ? await transport.replace(local.requestId, local.draft) : await transport.create(local.draft);
    const clean = writeDraft(store, { ...local, requestId: saved.id, dirty: false });
    return { ok: true, local: clean };
  } catch (error) {
    const kept = writeDraft(store, { ...local, dirty: true });
    return { ok: false, offline: isNetworkError(error), error, local: kept };
  }
}
