import { NextResponse } from 'next/server'
import type { ConnectNumberResult } from '@/lib/whatsapp/connect-number'
import { MAX_NUMBERS } from '@/lib/whatsapp/numbers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** Error text for a failed connect, shared with one-click connection. */
export function connectErrorResponse(result: Extract<ConnectNumberResult, { ok: false }>) {
  const message =
    result.reason === 'meta' && result.message
      ? result.message
      : t(`numbers.${result.reason}`, { max: MAX_NUMBERS })
  return NextResponse.json({ error: message, reason: result.reason }, { status: result.status })
}

