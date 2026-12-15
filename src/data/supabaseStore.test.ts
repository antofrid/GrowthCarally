import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseStore } from './supabaseStore';

describe('SupabaseStore.importResults', () => {
  it('importe par lots de 25 et rejoue un lot après une coupure réseau', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const sb = {
      rpc: vi.fn(async (_fn: string, args: { p_ids: string[] }) => {
        calls++;
        if (calls === 2) throw new TypeError('Load failed');
        return { data: { importes: args.p_ids.length, nouvelles: args.p_ids.length, erreurs: 0, propositions: 0 }, error: null };
      }),
      from: () => ({ insert: async () => ({ error: null }) }),
    } as unknown as SupabaseClient;
    const progress: number[] = [];
    const p = new SupabaseStore(sb).importResults(Array.from({ length: 60 }, (_, i) => `id${i}`), (d) => progress.push(d));
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.importes).toBe(60);
    expect(calls).toBe(4); // 3 lots + 1 nouvel essai
    expect(progress).toEqual([25, 50, 60]);
    vi.useRealTimers();
  });
});

describe('SupabaseStore.bulkUpdate', () => {
  it('met à jour par lots de 150 et journalise', async () => {
    const updates: { patch: Record<string, unknown>; ids: string[] }[] = [];
    const audit: unknown[] = [];
    const sb = {
      from: (t: string) => t === 'audit_log'
        ? { insert: async (x: unknown) => { audit.push(x); return { error: null }; } }
        : { update: (patch: Record<string, unknown>) => ({ in: (_c: string, ids: string[]) => ({ select: async () => { updates.push({ patch, ids }); return { data: ids.map((id) => ({ id })), error: null }; } }) }) },
    } as unknown as SupabaseClient;
    const n = await new SupabaseStore(sb).bulkUpdate(Array.from({ length: 320 }, (_, i) => `c${i}`), { status_id: 's1' });
    expect(n).toBe(320);
    expect(updates.map((u) => u.ids.length)).toEqual([150, 150, 20]);
    expect(updates[0].patch).toEqual({ status_id: 's1' });
    expect(audit).toHaveLength(1);
  });
});
