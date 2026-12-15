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
