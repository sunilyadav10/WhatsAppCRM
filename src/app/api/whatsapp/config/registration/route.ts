import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import {
  getPhoneNumberRegistration,
  registerPhoneNumber,
  requestVerificationCode,
  subscribeWabaToApp,
  verifyCode,
  type MetaPhoneRegistration,
} from '@/lib/whatsapp/meta-api'
import {
  explainMetaError,
  metaErrorPayload,
  type MetaConnectStep,
  type MetaErrorContext,
} from '@/lib/whatsapp/meta-error-explain'
import { decrypt } from '@/lib/whatsapp/encryption'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * /api/whatsapp/config/registration
 *
 * Guided registration of the saved number on the WhatsApp Cloud API,
 * so an admin never has to leave StayLine for Meta's screens:
 *
 *   GET                                 Meta's live view of the number
 *   POST { action: 'request_code', method: 'SMS' | 'VOICE' }
 *   POST { action: 'verify_code', code }
 *   POST { action: 'register', pin }    register + subscribe the account
 *
 * Every response carries the fresh `registration` state, so the panel
 * can move to the next step without a second round-trip.
 */

type Stage = 'verify' | 'register' | 'live'

export interface RegistrationState {
  phone_number_id: string
  display_phone_number: string | null
  verified_name: string | null
  status: string | null
  platform_type: string | null
  code_verification_status: string | null
  name_status: string | null
  /** Account that owns the number according to Meta. */
  messaging_account_id: string | null
  /** Account ID saved in StayLine. */
  saved_account_id: string | null
  /** Which step the panel should show next. */
  stage: Stage
}

/** The next step for a number, from Meta's own fields. */
export function registrationStage(reg: Pick<MetaPhoneRegistration, 'status' | 'platform_type' | 'code_verification_status'>): Stage {
  if (reg.status === 'CONNECTED' && reg.platform_type === 'CLOUD_API') return 'live'
  // Meta only exposes code_verification_status on numbers that need it;
  // anything other than an explicit NOT_VERIFIED / EXPIRED goes straight
  // to registration and lets /register say otherwise.
  if (reg.code_verification_status === 'NOT_VERIFIED' || reg.code_verification_status === 'EXPIRED') {
    return 'verify'
  }
  return 'register'
}

function toState(reg: MetaPhoneRegistration, savedAccountId: string | null): RegistrationState {
  return {
    phone_number_id: reg.id,
    display_phone_number: reg.display_phone_number ?? null,
    verified_name: reg.verified_name ?? null,
    status: reg.status ?? null,
    platform_type: reg.platform_type ?? null,
    code_verification_status: reg.code_verification_status ?? null,
    name_status: reg.name_status ?? null,
    messaging_account_id: reg.messaging_account_id,
    saved_account_id: savedAccountId,
    stage: registrationStage(reg),
  }
}

function metaFailure(err: unknown, step: MetaConnectStep, ctx: MetaErrorContext) {
  const explained = explainMetaError(err, step, ctx)
  console.error(`[whatsapp/registration] Meta ${step} failed:`, explained.metaMessage, {
    code: explained.code,
    subcode: explained.subcode,
    fbtrace_id: explained.fbtraceId,
  })
  return NextResponse.json(
    { error: explained.summary, field: explained.field, meta: metaErrorPayload(explained) },
    { status: explained.httpStatus },
  )
}

async function loadConfig() {
  const ctx = await requireRole('admin')
  const limit = checkRateLimit(`whatsapp-admin:${ctx.userId}`, RATE_LIMITS.whatsappAdmin)
  if (!limit.success) return { response: rateLimitResponse(limit) } as const

  const { data: config } = await ctx.supabase
    .from('whatsapp_config')
    .select('id, phone_number_id, waba_id, access_token')
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (!config) {
    return {
      response: NextResponse.json({ error: t('whatsappConfig.noConfigShort') }, { status: 404 }),
    } as const
  }

  let accessToken: string
  try {
    accessToken = decrypt(config.access_token)
  } catch {
    return {
      response: NextResponse.json(
        { error: t('whatsappConfig.tokenUndecryptable') },
        { status: 409 },
      ),
    } as const
  }

  return {
    ctx,
    config: config as { id: string; phone_number_id: string; waba_id: string | null },
    accessToken,
    metaCtx: { phoneNumberId: config.phone_number_id, wabaId: config.waba_id } as MetaErrorContext,
  } as const
}

function handleAuthError(err: unknown) {
  if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
    return toErrorResponse(err)
  }
  console.error('[whatsapp/registration] Unexpected error:', err)
  return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
}

export async function GET() {
  try {
    const loaded = await loadConfig()
    if ('response' in loaded) return loaded.response
    const { config, accessToken, metaCtx } = loaded
    try {
      const reg = await getPhoneNumberRegistration({
        phoneNumberId: config.phone_number_id,
        accessToken,
      })
      return NextResponse.json({ registration: toState(reg, config.waba_id) })
    } catch (err) {
      return metaFailure(err, 'registration_status', metaCtx)
    }
  } catch (err) {
    return handleAuthError(err)
  }
}

export async function POST(request: Request) {
  try {
    const loaded = await loadConfig()
    if ('response' in loaded) return loaded.response
    const { ctx, config, accessToken, metaCtx } = loaded
    const phoneNumberId = config.phone_number_id

    const body = (await request.json().catch(() => ({}))) as {
      action?: string
      method?: string
      code?: string
      pin?: string
      language?: string
    }

    const freshState = async () =>
      toState(await getPhoneNumberRegistration({ phoneNumberId, accessToken }), config.waba_id)

    if (body.action === 'request_code') {
      const method = body.method === 'VOICE' ? 'VOICE' : 'SMS'
      try {
        await requestVerificationCode({
          phoneNumberId,
          accessToken,
          method,
          language: typeof body.language === 'string' && /^[a-z]{2}(_[A-Z]{2})?$/.test(body.language)
            ? body.language
            : 'en_US',
        })
      } catch (err) {
        return metaFailure(err, 'request_code', metaCtx)
      }
      return NextResponse.json({ ok: true, method })
    }

    if (body.action === 'verify_code') {
      const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : ''
      if (!/^\d{6}$/.test(code)) {
        return NextResponse.json(
          { error: t('whatsappConfig.codeDigits'), field: 'verification_code' },
          { status: 400 },
        )
      }
      try {
        await verifyCode({ phoneNumberId, accessToken, code })
      } catch (err) {
        return metaFailure(err, 'verify_code', metaCtx)
      }
      try {
        return NextResponse.json({ ok: true, registration: await freshState() })
      } catch {
        return NextResponse.json({ ok: true })
      }
    }

    if (body.action === 'register') {
      const pin = typeof body.pin === 'string' ? body.pin : ''
      if (!/^\d{6}$/.test(pin)) {
        return NextResponse.json(
          { error: t('whatsappConfig.pinDigits'), field: 'pin' },
          { status: 400 },
        )
      }

      try {
        await registerPhoneNumber({ phoneNumberId, accessToken, pin })
      } catch (err) {
        const explained = explainMetaError(err, 'register', metaCtx)
        await ctx.supabase
          .from('whatsapp_config')
          .update({ last_registration_error: explained.summary, updated_at: new Date().toISOString() })
          .eq('account_id', ctx.accountId)
        return metaFailure(err, 'register', metaCtx)
      }

      // Registered. Make sure the account that actually owns the number
      // routes its events to this app, and fix a saved account ID that
      // points elsewhere (e.g. the old WhatsApp account ID under Meta's
      // newer model).
      let state: RegistrationState | null = null
      try {
        state = await freshState()
      } catch (err) {
        console.warn('[whatsapp/registration] Could not re-read the number after /register:', err)
      }
      const accountId = state?.messaging_account_id ?? config.waba_id
      let subscribedAt: string | null = null
      let subscribeError: string | null = null
      if (accountId) {
        try {
          await subscribeWabaToApp({ wabaId: accountId, accessToken })
          subscribedAt = new Date().toISOString()
        } catch (err) {
          subscribeError = explainMetaError(err, 'subscribe_waba', { ...metaCtx, wabaId: accountId }).summary
        }
      }

      const now = new Date().toISOString()
      const patch: Record<string, unknown> = {
        registered_at: now,
        status: 'connected',
        connected_at: now,
        last_registration_error: null,
        updated_at: now,
      }
      if (subscribedAt) patch.subscribed_apps_at = subscribedAt
      if (accountId && accountId !== config.waba_id) patch.waba_id = accountId
      const { error: updateError } = await ctx.supabase
        .from('whatsapp_config')
        .update(patch)
        .eq('account_id', ctx.accountId)
      if (updateError) {
        console.error('[whatsapp/registration] Saving registration failed:', updateError)
      }

      return NextResponse.json({
        ok: true,
        registration: state ? { ...state, saved_account_id: accountId ?? null } : null,
        subscribe_error: subscribeError,
      })
    }

    return NextResponse.json({ error: t('whatsappConfig.unknownAction') }, { status: 400 })
  } catch (err) {
    return handleAuthError(err)
  }
}
