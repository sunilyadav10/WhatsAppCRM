import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { isUuid } from '@/lib/api/v1/pagination'
import { NUMBER_PUBLIC_COLUMNS, cleanNumberLabel } from '@/lib/whatsapp/numbers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

type Ctx = { params: Promise<{ id: string }> }

/**
 * PATCH (admin+): { label?, make_primary? }. Making a number the main
 * one switches in a single step (make_primary_whatsapp_number).
 */
export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await params
    if (!isUuid(id)) return NextResponse.json({ error: t('numbers.notFound') }, { status: 404 })

    const body = (await request.json().catch(() => null)) as { label?: unknown; make_primary?: unknown } | null
    if (!body || (!('label' in body) && body.make_primary !== true)) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    const { data: row } = await supabase
      .from('whatsapp_config')
      .select('id')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!row) return NextResponse.json({ error: t('numbers.notFound') }, { status: 404 })

    if ('label' in body) {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ label: cleanNumberLabel(body.label), updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('account_id', accountId)
      if (error) {
        console.error('[numbers PATCH] label', error.message)
        return NextResponse.json({ error: t('numbers.save_failed') }, { status: 500 })
      }
    }
    if (body.make_primary === true) {
      const { error } = await supabase.rpc('make_primary_whatsapp_number', { p_id: id })
      if (error) {
        console.error('[numbers PATCH] make primary', error.message)
        return NextResponse.json({ error: t('numbers.save_failed') }, { status: 500 })
      }
    }

    const { data } = await supabase
      .from('whatsapp_config')
      .select(NUMBER_PUBLIC_COLUMNS)
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    return NextResponse.json({ number: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * DELETE (admin+): disconnect an extra number. The main number is
 * removed with "Reset configuration" in the main form (or made not-main
 * first), so this refuses it. Chats on the removed number fall back to
 * the main number (foreign key ON DELETE SET NULL).
 */
export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id } = await params
    if (!isUuid(id)) return NextResponse.json({ error: t('numbers.notFound') }, { status: 404 })

    const { data: row } = await supabase
      .from('whatsapp_config')
      .select('id, is_primary')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!row) return NextResponse.json({ error: t('numbers.notFound') }, { status: 404 })
    if (row.is_primary) return NextResponse.json({ error: t('numbers.primaryLocked') }, { status: 409 })

    const { error } = await supabase
      .from('whatsapp_config')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
      .eq('is_primary', false)
    if (error) {
      console.error('[numbers DELETE]', error.message)
      return NextResponse.json({ error: t('numbers.save_failed') }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
