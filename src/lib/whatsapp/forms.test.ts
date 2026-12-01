import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fieldLabel,
  formMessagePayload,
  formStartFromJson,
  isFormToken,
  listPublishedForms,
  newFormToken,
  parseFormReply,
  readFormStart,
} from './forms'
import { recordFormReply } from './form-store'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('form tokens', () => {
  it('makes tokens the webhook recognises', () => {
    const token = newFormToken()
    expect(isFormToken(token)).toBe(true)
    expect(isFormToken('form_xyz')).toBe(false)
    expect(isFormToken(null)).toBe(false)
  })
})

describe('formStartFromJson', () => {
  it('reads the first screen and the endpoint flag', () => {
    expect(formStartFromJson({ screens: [{ id: 'WELCOME' }, { id: 'DONE' }] })).toEqual({
      screen: 'WELCOME',
      dataExchange: false,
    })
    expect(formStartFromJson({ data_api_version: '3.0', screens: [{ id: 'A' }] }).dataExchange).toBe(true)
    expect(formStartFromJson(null)).toEqual({ screen: null, dataExchange: false })
  })
})

describe('formMessagePayload', () => {
  it('builds a navigate flow message', () => {
    const payload = formMessagePayload({
      to: '919999999999',
      flowId: '123',
      flowToken: 'form_' + 'a'.repeat(32),
      body: 'Please fill this in',
      cta: 'Open form',
      start: { screen: 'WELCOME', dataExchange: false },
    }) as { type: string; to: string; interactive: { type: string; action: { parameters: Record<string, unknown> } } }
    expect(payload.type).toBe('interactive')
    expect(payload.to).toBe('919999999999')
    expect(payload.interactive.type).toBe('flow')
    expect(payload.interactive.action.parameters).toMatchObject({
      flow_id: '123',
      flow_cta: 'Open form',
      flow_action: 'navigate',
      flow_action_payload: { screen: 'WELCOME' },
    })
  })

  it('uses data_exchange for forms with an endpoint', () => {
    const payload = formMessagePayload({
      to: '919999999999',
      flowId: '1',
      flowToken: 't',
      body: 'b',
      cta: 'c',
      start: { screen: 'A', dataExchange: true },
    }) as { interactive: { action: { parameters: Record<string, unknown> } } }
    expect(payload.interactive.action.parameters.flow_action).toBe('data_exchange')
    expect(payload.interactive.action.parameters.flow_action_payload).toBeUndefined()
  })
})

describe('parseFormReply', () => {
  it('turns answers into readable lines', () => {
    const reply = parseFormReply(
      JSON.stringify({
        flow_token: 'form_' + 'b'.repeat(32),
        full_name: 'Asha Rao',
        arrivalDate: '2026-12-24',
        screen_0_extras_0: ['Late check-in', 'Airport pickup'],
        newsletter: true,
        empty: '',
      }),
    )
    expect(reply.token).toBe('form_' + 'b'.repeat(32))
    expect(reply.fields).toEqual([
      { label: 'Full name', value: 'Asha Rao' },
      { label: 'Arrival date', value: '2026-12-24' },
      { label: 'Extras', value: 'Late check-in, Airport pickup' },
      { label: 'Newsletter', value: 'Yes' },
    ])
    expect(reply.text.split('\n')[0]).toBe('Form answers')
    expect(reply.answers).not.toHaveProperty('flow_token')
  })

  it('survives bad JSON', () => {
    expect(parseFormReply('not json')).toMatchObject({ token: null, fields: [], text: 'Form answers' })
  })

  it('labels keys plainly', () => {
    expect(fieldLabel('date_of_birth')).toBe('Date of birth')
    expect(fieldLabel('roomType')).toBe('Room type')
  })
})

describe('Meta calls', () => {
  it('lists only published forms', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: '2', name: 'Zeta', status: 'PUBLISHED', categories: ['SIGN_UP'] },
              { id: '1', name: 'Alpha', status: 'PUBLISHED' },
              { id: '3', name: 'Draft', status: 'DRAFT' },
            ],
          }),
          { status: 200 },
        ),
      ),
    )
    const forms = await listPublishedForms({ wabaId: '99', accessToken: 'tok' })
    expect(forms.map((f) => f.name)).toEqual(['Alpha', 'Zeta'])
  })

  it('does not follow a download link outside Meta', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ asset_type: 'FLOW_JSON', download_url: 'https://evil.example/x' }] }), {
        status: 200,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await readFormStart({ flowId: '1', accessToken: 'tok' })).toEqual({ screen: null, dataExchange: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads the first screen from a Meta-hosted flow JSON', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ asset_type: 'FLOW_JSON', download_url: 'https://lookaside.fbsbx.com/flow.json' }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ screens: [{ id: 'BOOKING' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await readFormStart({ flowId: '1', accessToken: 'tok' })).toEqual({ screen: 'BOOKING', dataExchange: false })
  })
})

describe('recordFormReply', () => {
  function db(rows: unknown[]) {
    const calls: Record<string, unknown>[] = []
    const chain: Record<string, unknown> = {}
    chain.update = (v: unknown) => (calls.push({ update: v }), chain)
    chain.eq = (k: string, v: unknown) => (calls.push({ [k]: v }), chain)
    chain.select = async () => ({ data: rows, error: null })
    return { client: { from: () => chain } as never, calls }
  }

  it('ignores unknown tokens without touching the database', async () => {
    const { client, calls } = db([])
    expect(await recordFormReply(client, { accountId: 'a', contactId: 'c', token: 'nope', answers: {} })).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('stores answers scoped to the account and contact', async () => {
    const { client, calls } = db([{ id: 's1' }])
    const token = 'form_' + 'c'.repeat(32)
    expect(await recordFormReply(client, { accountId: 'a', contactId: 'c', token, answers: { x: 1 } })).toBe(true)
    expect(calls).toContainEqual({ flow_token: token })
    expect(calls).toContainEqual({ account_id: 'a' })
    expect(calls).toContainEqual({ contact_id: 'c' })
  })
})
