import type { SupabaseClient } from '@supabase/supabase-js'

import { csvCell } from '@/lib/contacts/export-csv'

export const REPORT_RANGES = [1, 7, 30, 90] as const
export type ReportRange = (typeof REPORT_RANGES)[number]

export interface AgentRow {
  userId: string
  name: string | null
  role: string | null
  assigned: number
  openNow: number
  chatsHandled: number
  messagesSent: number
  replies: number
  medianMinutes: number | null
  p90Minutes: number | null
  /** 0..1, share of replies within the reply time target. */
  withinTarget: number | null
}

export interface AgentReport {
  days: ReportRange
  periodStart: string
  replyTargetMinutes: number
  unassignedOpen: number
  members: AgentRow[]
}

export async function loadAgentReport(
  db: SupabaseClient,
  days: ReportRange,
  timeZone: string,
): Promise<AgentReport> {
  const { data, error } = await db.rpc('agent_report', { p_days: days, p_tz: timeZone })
  if (error) throw error
  return data as AgentReport
}

/** Compact duration for reply times: "40 s", "12 min", "2 h 5 min", "3 d 4 h". */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return '-'
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} s`
  if (minutes < 60) return `${Math.round(minutes)} min`
  const totalMin = Math.round(minutes)
  if (totalMin < 24 * 60) {
    const h = Math.floor(totalMin / 60)
    const m = totalMin % 60
    return m ? `${h} h ${m} min` : `${h} h`
  }
  const totalH = Math.round(minutes / 60)
  const d = Math.floor(totalH / 24)
  const h = totalH % 24
  return h ? `${d} d ${h} h` : `${d} d`
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return '-'
  return `${Math.round(ratio * 100)}%`
}

/** Totals across the team, for the summary line and the CSV footer. */
export function teamTotals(rows: readonly AgentRow[]) {
  return rows.reduce(
    (acc, r) => ({
      assigned: acc.assigned + (r.assigned ?? 0),
      chatsHandled: acc.chatsHandled + (r.chatsHandled ?? 0),
      messagesSent: acc.messagesSent + (r.messagesSent ?? 0),
      replies: acc.replies + (r.replies ?? 0),
      openNow: acc.openNow + (r.openNow ?? 0),
    }),
    { assigned: 0, chatsHandled: 0, messagesSent: 0, replies: 0, openNow: 0 },
  )
}

export const REPORT_CSV_HEADERS = [
  'teammate',
  'role',
  'chats_assigned',
  'chats_handled',
  'replies',
  'messages_sent',
  'median_reply_minutes',
  'p90_reply_minutes',
  'within_target_percent',
  'open_now',
] as const

export function agentReportCsv(report: AgentReport): string {
  const round = (n: number | null) => (n == null ? '' : String(Math.round(n * 10) / 10))
  const lines = [REPORT_CSV_HEADERS.join(',')]
  for (const r of report.members) {
    lines.push(
      [
        r.name ?? '',
        r.role ?? '',
        String(r.assigned),
        String(r.chatsHandled),
        String(r.replies),
        String(r.messagesSent),
        round(r.medianMinutes),
        round(r.p90Minutes),
        r.withinTarget == null ? '' : String(Math.round(r.withinTarget * 100)),
        String(r.openNow),
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `﻿${lines.join('\r\n')}\r\n`
}
