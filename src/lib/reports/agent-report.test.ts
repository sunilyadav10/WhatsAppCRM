import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

import {
  agentReportCsv,
  formatMinutes,
  formatPercent,
  loadAgentReport,
  teamTotals,
  type AgentReport,
} from './agent-report'

const row = (over: Partial<AgentReport['members'][number]> = {}) => ({
  userId: 'u1',
  name: 'Ana',
  role: 'agent',
  assigned: 3,
  openNow: 2,
  chatsHandled: 4,
  messagesSent: 20,
  replies: 9,
  medianMinutes: 4.26,
  p90Minutes: 31,
  withinTarget: 0.666,
  ...over,
})

describe('formatMinutes', () => {
  it('picks a readable unit', () => {
    expect(formatMinutes(null)).toBe('-')
    expect(formatMinutes(0.4)).toBe('24 s')
    expect(formatMinutes(12.4)).toBe('12 min')
    expect(formatMinutes(125)).toBe('2 h 5 min')
    expect(formatMinutes(120)).toBe('2 h')
    expect(formatMinutes(60 * 24 * 3 + 60 * 4)).toBe('3 d 4 h')
  })
})

describe('formatPercent', () => {
  it('rounds and handles missing values', () => {
    expect(formatPercent(0.666)).toBe('67%')
    expect(formatPercent(null)).toBe('-')
  })
})

describe('teamTotals', () => {
  it('adds up counts', () => {
    expect(teamTotals([row(), row({ assigned: 1, replies: 1 })])).toMatchObject({ assigned: 4, replies: 10 })
  })
})

describe('agentReportCsv', () => {
  it('writes one line per teammate with a BOM', () => {
    const csv = agentReportCsv({
      days: 7,
      periodStart: '2026-11-23T00:00:00Z',
      replyTargetMinutes: 5,
      unassignedOpen: 0,
      members: [row(), row({ name: '=cmd', medianMinutes: null, withinTarget: null })],
    })
    const lines = csv.replace('﻿', '').trim().split('\r\n')
    expect(lines[0]).toBe(
      'teammate,role,chats_assigned,chats_handled,replies,messages_sent,median_reply_minutes,p90_reply_minutes,within_target_percent,open_now',
    )
    expect(lines[1]).toBe('Ana,agent,3,4,9,20,4.3,31,67,2')
    expect(lines[2]).toBe("'=cmd,agent,3,4,9,20,,31,,2")
  })
})

describe('loadAgentReport', () => {
  it('calls the agent_report function with the range and time zone', async () => {
    const rpc = vi.fn(async () => ({ data: { members: [] }, error: null }))
    await loadAgentReport({ rpc } as unknown as SupabaseClient, 30, 'Asia/Kolkata')
    expect(rpc).toHaveBeenCalledWith('agent_report', { p_days: 30, p_tz: 'Asia/Kolkata' })
  })
})
