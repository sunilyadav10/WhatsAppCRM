import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  afterCallbacks: [] as (() => unknown)[],
  automation: null as null | { id: string; account_id: string; is_active: boolean },
  filters: [] as unknown[][],
  run: vi.fn(async () => true),
  findOrCreateContact: vi.fn(async () => ({ id: 'contact1', created: true })),
  findOrCreateConversation: vi.fn(async () => 'conv1'),
}));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (callback: () => unknown) => {
    mocks.afterCallbacks.push(callback);
  },
}));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: (...args: unknown[]) => {
          mocks.filters.push(['eq', ...args]);
          return chain;
        },
        filter: (...args: unknown[]) => {
          mocks.filters.push(['filter', ...args]);
          return chain;
        },
        maybeSingle: async () => ({ data: mocks.automation, error: null }),
      };
      return chain;
    },
  }),
}));
vi.mock('@/lib/automations/engine', () => ({ runWebhookAutomation: mocks.run }));
vi.mock('@/lib/api/v1/contacts', () => ({
  ContactError: class ContactError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
  findOrCreateContact: mocks.findOrCreateContact,
  resolveAuditUserId: async () => 'owner1',
}));
vi.mock('@/lib/conversations/find-or-create', () => ({ findOrCreateConversation: mocks.findOrCreateConversation }));

import { GET, POST } from './route';

const TOKEN = 'a'.repeat(32);

function post(body: unknown, token = TOKEN) {
  const req = new Request(`https://app.example.com/api/automations/hooks/${token}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ token }) });
}

beforeEach(() => {
  mocks.afterCallbacks.length = 0;
  mocks.filters.length = 0;
  mocks.automation = { id: 'auto1', account_id: 'acc1', is_active: true };
  vi.clearAllMocks();
});

describe('POST /api/automations/hooks/:token', () => {
  it('finds the contact, opens a chat and queues the run with the posted fields', async () => {
    const res = await post({ phone: '+447700900123', name: 'Alex', order: { id: 7 } });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true, contact_id: 'contact1', contact_created: true });
    expect(mocks.filters).toContainEqual(['filter', 'trigger_config->>token', 'eq', TOKEN]);
    expect(mocks.findOrCreateContact).toHaveBeenCalledWith(expect.anything(), 'acc1', 'owner1', {
      phone: '+447700900123',
      name: 'Alex',
      email: undefined,
    });
    expect(mocks.findOrCreateConversation).toHaveBeenCalledWith(expect.anything(), 'acc1', 'owner1', 'contact1');

    expect(mocks.afterCallbacks).toHaveLength(1);
    await mocks.afterCallbacks[0]();
    expect(mocks.run).toHaveBeenCalledWith({
      automationId: 'auto1',
      accountId: 'acc1',
      contactId: 'contact1',
      vars: { phone: '+447700900123', name: 'Alex', order_id: '7' },
    });
  });

  it('rejects a malformed token without a lookup', async () => {
    const res = await post({ phone: '+447700900123' }, 'nope');
    expect(res.status).toBe(404);
    expect(mocks.filters).toEqual([]);
  });

  it('answers 404 for an unknown token and 409 when switched off', async () => {
    mocks.automation = null;
    expect((await post({ phone: '+447700900123' })).status).toBe(404);
    mocks.automation = { id: 'auto1', account_id: 'acc1', is_active: false };
    expect((await post({ phone: '+447700900123' })).status).toBe(409);
    expect(mocks.findOrCreateContact).not.toHaveBeenCalled();
  });

  it('needs a JSON object with a phone', async () => {
    expect((await post('not json')).status).toBe(400);
    expect((await post([1, 2])).status).toBe(400);
    expect((await post({ name: 'No phone' })).status).toBe(400);
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it('refuses bodies over 64 KB', async () => {
    const res = await post({ phone: '+447700900123', note: 'x'.repeat(70 * 1024) });
    expect(res.status).toBe(413);
  });

  it('only accepts POST', () => {
    expect(GET().status).toBe(405);
  });
});
