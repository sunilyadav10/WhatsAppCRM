import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  dispatch: vi.fn(async () => {}),
  before: { assigned_agent_id: null as string | null } as { assigned_agent_id: string | null } | null,
  after: { assigned_agent_id: 'agent-1' as string | null },
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn(() => Response.json({ error: 'forbidden' }, { status: 403 })),
}));

vi.mock('@/lib/automations/engine', () => ({
  dispatchConversationAssigned: mocks.dispatch,
}));

import { POST } from './route';

function supabase() {
  const chain: Record<string, unknown> = {
    from: () => chain,
    select: () => chain,
    update: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: mocks.before, error: null }),
    single: async () => ({ data: mocks.after, error: null }),
  };
  return chain;
}

const call = (body: unknown) =>
  POST(new Request('http://test', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: 'conv-1' }),
  });

describe('POST /api/conversations/:id/assign', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.requireRole.mockResolvedValue({ supabase: supabase(), accountId: 'acc', userId: 'u1' });
    mocks.before = { assigned_agent_id: null };
    mocks.after = { assigned_agent_id: 'agent-1' };
  });

  it('assigns and fires the conversation_assigned trigger', async () => {
    const res = await call({ agent_id: 'agent-1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ assigned_agent_id: 'agent-1' });
    expect(mocks.dispatch).toHaveBeenCalledWith({
      accountId: 'acc',
      conversationId: 'conv-1',
      agentId: 'agent-1',
    });
  });

  it('does not fire when the assignee did not change or was cleared', async () => {
    mocks.before = { assigned_agent_id: 'agent-1' };
    await call({ agent_id: 'agent-1' });
    mocks.before = { assigned_agent_id: 'agent-1' };
    mocks.after = { assigned_agent_id: null };
    await call({ agent_id: null });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('rejects a bad body and an unknown conversation', async () => {
    expect((await call({ agent_id: 5 })).status).toBe(400);
    mocks.before = null;
    expect((await call({ agent_id: 'agent-1' })).status).toBe(404);
  });
});
