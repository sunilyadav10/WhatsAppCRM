import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { buildContactsCsv } from '@/lib/contacts/export-csv';

/**
 * GET /api/contacts/export
 *
 * Downloads every contact in the account as CSV, with tags, opt-out
 * state and custom fields. Admins only, because it hands over the
 * whole customer list in one file.
 */
export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const { csv, rows, truncated } = await buildContactsCsv(ctx.supabase, ctx.accountId);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="contacts-${date}.csv"`,
        'Cache-Control': 'no-store',
        'X-Export-Rows': String(rows),
        'X-Export-Truncated': truncated ? '1' : '0',
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
