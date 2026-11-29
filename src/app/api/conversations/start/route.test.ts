import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  findOrCreateContact: vi.fn(),
  findOrCreateConversation: vi.fn(),
  contactRow: null as { id: string } | null,
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth failed' }, { status: 403 })),
}));

vi.mock('@/lib/api/v1/contacts', () => ({
  ContactError: class ContactError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  findOrCreateContact: mocks.findOrCreateContact,
}));

vi.mock('@/lib/conversations/find-or-create', () => ({
  findOrCreateConversation: mocks.findOrCreateConversation,
}));

import { ContactError } from '@/lib/api/v1/contacts';
import { POST } from './route';

function supabase() {
  const chain: Record<string, unknown> = {
    from: () => chain,
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: mocks.contactRow, error: null }),
  };
  return chain;
}

function req(body: unknown) {
  return new Request('http://test/api/conversations/start', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

describe('POST /api/conversations/start', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.contactRow = null;
    mocks.requireRole.mockResolvedValue({ supabase: supabase(), accountId: 'acc', userId: 'u1' });
    mocks.findOrCreateConversation.mockResolvedValue('conv-1');
  });

  it('opens a chat with an existing contact', async () => {
    mocks.contactRow = { id: 'c1' };
    const res = await POST(req({ contact_id: 'c1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversation_id: 'conv-1', contact_id: 'c1', created_contact: false });
    expect(mocks.findOrCreateConversation).toHaveBeenCalledWith(expect.anything(), 'acc', 'u1', 'c1');
  });

  it("404s for a contact outside the account", async () => {
    const res = await POST(req({ contact_id: 'other' }));
    expect(res.status).toBe(404);
    expect(mocks.findOrCreateConversation).not.toHaveBeenCalled();
  });

  it('creates the contact for a new number', async () => {
    mocks.findOrCreateContact.mockResolvedValue({ id: 'c9', created: true });
    const res = await POST(req({ phone: '+447700900123', name: '  Ana  ' }));
    expect(res.status).toBe(200);
    expect(mocks.findOrCreateContact).toHaveBeenCalledWith(expect.anything(), 'acc', 'u1', {
      phone: '+447700900123',
      name: 'Ana',
    });
    expect((await res.json()).created_contact).toBe(true);
  });

  it('explains a number without country code', async () => {
    mocks.findOrCreateContact.mockRejectedValue(new ContactError('bad phone', 400));
    const res = await POST(req({ phone: '07700900123' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/country code/);
  });

  it('needs a contact or a phone', async () => {
    const res = await POST(req({}));
    expect(res.status).toBe(400);
  });
});
