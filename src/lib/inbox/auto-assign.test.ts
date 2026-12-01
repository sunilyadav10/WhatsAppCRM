import { beforeEach, describe, expect, it, vi } from 'vitest'

const resolveMock = vi.fn()
const dispatchMock = vi.fn()
const teamMock = vi.fn()
vi.mock('@/lib/automations/engine', () => ({
  resolveRoundRobinAssignee: (...a: unknown[]) => resolveMock(...a),
  dispatchConversationAssigned: (...a: unknown[]) => dispatchMock(...a),
  teamMemberIds: (...a: unknown[]) => teamMock(...a),
}))

import { maybeAutoAssign } from './auto-assign'

interface State {
  account: Record<string, unknown> | null
  ai: Record<string, unknown> | null
  conv: Record<string, unknown> | null
  claimed: unknown[]
  updates: Record<string, unknown>[]
}

function fakeDb(state: State) {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {}
      let isUpdate = false
      const chain = () => q
      q.select = () => chain()
      q.eq = () => chain()
      q.is = () => chain()
      q.update = (row: Record<string, unknown>) => {
        isUpdate = true
        state.updates.push(row)
        return chain()
      }
      q.maybeSingle = async () => ({
        data: table === 'accounts' ? state.account : table === 'ai_configs' ? state.ai : state.conv,
        error: null,
      })
      q.then = (resolve: (v: unknown) => unknown) =>
        resolve({ data: isUpdate ? state.claimed : null, error: null })
      return q
    },
  }
}

const base = (): State => ({
  account: { auto_assign_enabled: true, auto_assign_pool: null, auto_assign_online_only: false },
  ai: null,
  conv: { status: 'open', assigned_agent_id: null },
  claimed: [{ id: 'c1' }],
  updates: [],
})

const run = (s: State) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  maybeAutoAssign({ db: fakeDb(s) as any, accountId: 'acc', conversationId: 'c1' })

describe('maybeAutoAssign', () => {
  beforeEach(() => {
    resolveMock.mockReset().mockResolvedValue('agent-1')
    dispatchMock.mockReset().mockResolvedValue(undefined)
    teamMock.mockReset().mockResolvedValue([])
  })

  it('picks only from the team when the chat sits in a team queue', async () => {
    const s = base()
    s.account = { auto_assign_enabled: true, auto_assign_pool: ['a', 'b'], auto_assign_online_only: false }
    s.conv = { status: 'open', assigned_agent_id: null, team_id: 'team-1' }
    teamMock.mockResolvedValue(['t1', 't2'])
    await run(s)
    expect(teamMock).toHaveBeenCalledWith(expect.anything(), 'acc', 'team-1')
    expect(resolveMock).toHaveBeenCalledWith(expect.anything(), 'acc', { pool: ['t1', 't2'], onlineOnly: false })
  })

  it('falls back to the account pool when the team has no members', async () => {
    const s = base()
    s.account = { auto_assign_enabled: true, auto_assign_pool: ['a'], auto_assign_online_only: false }
    s.conv = { status: 'open', assigned_agent_id: null, team_id: 'empty' }
    await run(s)
    expect(resolveMock).toHaveBeenCalledWith(expect.anything(), 'acc', { pool: ['a'], onlineOnly: false })
  })

  it('does nothing when the setting is off', async () => {
    const s = base()
    s.account = { auto_assign_enabled: false }
    expect(await run(s)).toEqual({ assigned: false, reason: 'off' })
    expect(resolveMock).not.toHaveBeenCalled()
  })

  it('stands down while AI auto-reply is on', async () => {
    const s = base()
    s.ai = { auto_reply_enabled: true, is_active: true }
    expect(await run(s)).toEqual({ assigned: false, reason: 'ai_handles' })
  })

  it('skips chats that already have an owner or are closed', async () => {
    const owned = base()
    owned.conv = { status: 'open', assigned_agent_id: 'x' }
    expect(await run(owned)).toEqual({ assigned: false, reason: 'already_assigned' })
    const closed = base()
    closed.conv = { status: 'closed', assigned_agent_id: null }
    expect(await run(closed)).toEqual({ assigned: false, reason: 'closed' })
  })

  it('passes the pool and online-only setting to the picker', async () => {
    const s = base()
    s.account = { auto_assign_enabled: true, auto_assign_pool: ['a', 'b'], auto_assign_online_only: true }
    await run(s)
    expect(resolveMock).toHaveBeenCalledWith(expect.anything(), 'acc', {
      pool: ['a', 'b'],
      onlineOnly: true,
    })
  })

  it('leaves the chat unassigned when nobody is available', async () => {
    resolveMock.mockResolvedValue(null)
    expect(await run(base())).toEqual({ assigned: false, reason: 'nobody_available' })
    expect(dispatchMock).not.toHaveBeenCalled()
  })

  it('assigns and notifies when the claim lands', async () => {
    const s = base()
    expect(await run(s)).toEqual({ assigned: true, agentId: 'agent-1' })
    expect(s.updates).toEqual([{ assigned_agent_id: 'agent-1' }])
    expect(dispatchMock).toHaveBeenCalledWith({ accountId: 'acc', conversationId: 'c1', agentId: 'agent-1' })
  })

  it('does not notify when another message claimed the chat first', async () => {
    const s = base()
    s.claimed = []
    expect(await run(s)).toEqual({ assigned: false, reason: 'already_assigned' })
    expect(dispatchMock).not.toHaveBeenCalled()
  })

  it('never throws', async () => {
    resolveMock.mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await run(base())).toEqual({ assigned: false, reason: 'error' })
  })
})
