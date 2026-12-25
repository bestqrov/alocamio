import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_KEY, clearDraft, readDraft, syncDraft, writeDraft, type DraftTransport, type KeyValueStore } from './request-draft';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

class NetworkDown extends Error {}
const isNetwork = (e: unknown) => e instanceof NetworkDown;

function server() {
  const calls: string[] = [];
  let online = true;
  const t: DraftTransport & { calls: string[]; setOnline(v: boolean): void } = {
    calls,
    setOnline: (v) => (online = v),
    async create() {
      calls.push('create');
      if (!online) throw new NetworkDown();
      return { id: 'req-1' };
    },
    async replace(id) {
      calls.push(`replace:${id}`);
      if (!online) throw new NetworkDown();
      return { id };
    },
  };
  return t;
}

test('spec test 10: a draft written offline survives a reload and is sent once back online', async () => {
  const store = memoryStore();
  const api = server();
  api.setOnline(false);

  const local = writeDraft(store, { requestId: null, draft: { pickupCityId: 12, notes: 'canapé' }, step: 1, dirty: true });
  const first = await syncDraft(store, local, api, isNetwork);
  assert.equal(first.ok, false);
  assert.equal(first.ok === false && first.offline, true);

  // "Reload": everything comes back from storage, still marked as not sent.
  const reloaded = readDraft(store);
  assert.deepEqual(reloaded?.draft, { pickupCityId: 12, notes: 'canapé' });
  assert.equal(reloaded?.dirty, true);
  assert.equal(reloaded?.step, 1);

  api.setOnline(true);
  const second = await syncDraft(store, reloaded!, api, isNetwork);
  assert.equal(second.ok, true);
  assert.equal(readDraft(store)?.requestId, 'req-1');
  assert.equal(readDraft(store)?.dirty, false);

  // Later edits replace the same server draft instead of creating a new one.
  await syncDraft(store, { ...readDraft(store)!, draft: { pickupCityId: 12, notes: 'canapé + table' }, dirty: true }, api, isNetwork);
  assert.deepEqual(api.calls, ['create', 'create', 'replace:req-1']);
});

test('a server refusal is not mistaken for being offline', async () => {
  const store = memoryStore();
  const api: DraftTransport = {
    create: async () => {
      throw new Error('validation_failed');
    },
    replace: async () => ({ id: 'x' }),
  };
  const r = await syncDraft(store, writeDraft(store, { requestId: null, draft: {}, step: 0, dirty: true }), api, isNetwork);
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.offline, false);
  assert.equal(readDraft(store)?.dirty, true);
});

test('corrupt or missing storage is handled', () => {
  const store = memoryStore();
  assert.equal(readDraft(store), null);
  store.setItem(DRAFT_KEY, '{not json');
  assert.equal(readDraft(store), null);
  writeDraft(store, { requestId: 'r', draft: {}, step: 0, dirty: false });
  clearDraft(store);
  assert.equal(readDraft(store), null);

  const broken: KeyValueStore = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => undefined,
  };
  assert.equal(readDraft(broken), null);
  assert.equal(writeDraft(broken, { requestId: null, draft: {}, step: 0, dirty: true }).dirty, true);
});
