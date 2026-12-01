import { beforeEach, describe, expect, it, vi } from 'vitest';

const OWNER = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const AGENT = '33333333-3333-4333-8333-333333333333';

const mocks = vi.hoisted(() => ({
  ctx: { userId: '', accountId: 'acc1', role: 'admin' },
  target: null as null | { user_id: string; full_name: string; email: string; account_role: string },
  deleted: [] as string[],
  logged: [] as unknown[],
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => mocks.ctx,
  toErrorResponse: () => new Response('err', { status: 500 }),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: () => new Response('slow', { status: 429 }),
  RATE_LIMITS: { adminAction: {} },
}));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: mocks.target, error: null }),
        insert: async (row: unknown) => {
          if (table === 'activity_log') mocks.logged.push(row);
          return { error: null };
        },
      };
      return chain;
    },
    auth: {
      admin: {
        mfa: {
          listFactors: async () => ({ data: { factors: [{ id: 'f1' }, { id: 'f2' }] }, error: null }),
          deleteFactor: async ({ id }: { id: string }) => {
            mocks.deleted.push(id);
            return { error: null };
          },
        },
      },
    },
  }),
}));

import { DELETE } from './route';

const call = (userId: string) => DELETE(new Request('https://x'), { params: Promise.resolve({ userId }) });

beforeEach(() => {
  mocks.ctx = { userId: ADMIN, accountId: 'acc1', role: 'admin' };
  mocks.target = { user_id: AGENT, full_name: 'Sam', email: 's@x.com', account_role: 'agent' };
  mocks.deleted = [];
  mocks.logged = [];
});

describe('DELETE /api/account/members/:userId/two-step', () => {
  it('removes every factor of a teammate and logs it', async () => {
    const res = await call(AGENT);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, removed: 2 });
    expect(mocks.deleted).toEqual(['f1', 'f2']);
    expect(mocks.logged[0]).toMatchObject({ action: 'member.two_step_reset', entity_id: AGENT, entity_label: 'Sam' });
  });

  it('refuses yourself, a higher role, and someone outside the workspace', async () => {
    expect((await call(ADMIN)).status).toBe(400);
    mocks.target = { user_id: OWNER, full_name: 'Owner', email: 'o@x.com', account_role: 'owner' };
    expect((await call(OWNER)).status).toBe(403);
    mocks.target = null;
    expect((await call(AGENT)).status).toBe(404);
    expect(mocks.deleted).toEqual([]);
  });

  it('rejects a malformed id', async () => {
    expect((await call('nope')).status).toBe(400);
  });
});
