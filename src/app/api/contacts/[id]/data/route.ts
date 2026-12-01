import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  PersonalDataError,
  collectContactData,
  eraseContactData,
  logContactExport,
} from '@/lib/contacts/personal-data';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(err: unknown) {
  if (err instanceof PersonalDataError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return toErrorResponse(err);
}

/**
 * GET /api/contacts/:id/data
 *
 * Everything held about one contact as a JSON file, for a customer who
 * asks for a copy of their data. Admins only; each download is logged.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid contact id' }, { status: 400 });
    const db = supabaseAdmin();
    const data = await collectContactData(db, ctx.accountId, id);
    const contact = data.contact as { name?: string | null; phone?: string | null };
    await logContactExport(db, ctx.accountId, id, ctx.userId, contact.name || contact.phone || id);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="contact-data-${id.slice(0, 8)}-${date}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return fail(err);
  }
}

/**
 * DELETE /api/contacts/:id/data   { confirm: true }
 *
 * Erase a contact and everything tied to them, for a customer who asks
 * to be deleted. Admins only. Cannot be undone.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid contact id' }, { status: 400 });
    const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
    if (body?.confirm !== true) {
      return NextResponse.json({ error: 'Confirmation required' }, { status: 400 });
    }
    const result = await eraseContactData(supabaseAdmin(), ctx.accountId, id, ctx.userId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return fail(err);
  }
}
