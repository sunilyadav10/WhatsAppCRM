import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  buildContactsCsv: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn(() => Response.json({ error: 'forbidden' }, { status: 403 })),
}));

vi.mock('@/lib/contacts/export-csv', () => ({
  buildContactsCsv: mocks.buildContactsCsv,
}));

import { GET } from './route';

describe('GET /api/contacts/export', () => {
  beforeEach(() => {
    mocks.requireRole.mockReset();
    mocks.buildContactsCsv.mockReset();
  });

  it('requires an admin and returns a CSV download', async () => {
    mocks.requireRole.mockResolvedValue({ supabase: {}, accountId: 'acc-1', userId: 'u1' });
    mocks.buildContactsCsv.mockResolvedValue({ csv: 'name,phone\r\n', rows: 0, truncated: false });

    const res = await GET();

    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.buildContactsCsv).toHaveBeenCalledWith({}, 'acc-1');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/csv');
    expect(res.headers.get('Content-Disposition')).toMatch(/attachment; filename="contacts-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(res.headers.get('X-Export-Truncated')).toBe('0');
    expect(await res.text()).toBe('name,phone\r\n');
  });

  it('refuses non-admins', async () => {
    mocks.requireRole.mockRejectedValue(new Error('forbidden'));
    const res = await GET();
    expect(res.status).toBe(403);
    expect(mocks.buildContactsCsv).not.toHaveBeenCalled();
  });
});
