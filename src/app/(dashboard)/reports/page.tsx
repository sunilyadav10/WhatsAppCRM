"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { BarChart3, Download, Inbox, Loader2, Settings2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { createClient } from "@/lib/supabase/client"
import { browserTimeZone } from "@/lib/dashboard/overview"
import {
  REPORT_RANGES,
  agentReportCsv,
  formatMinutes,
  formatPercent,
  loadAgentReport,
  teamTotals,
  type AgentReport,
  type ReportRange,
} from "@/lib/reports/agent-report"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { CsatReport } from "@/components/reports/csat-report"

/**
 * Team performance: how many chats each teammate took, how fast they
 * replied, and how often they met the reply time target.
 */
export default function ReportsPage() {
  const t = useTranslations("Reports")
  const [days, setDays] = useState<ReportRange>(7)
  const [loaded, setLoaded] = useState<{
    days: ReportRange
    report: AgentReport | null
    error: string | null
  } | null>(null)
  // A result for another range counts as still loading.
  const current = loaded?.days === days ? loaded : null
  const report = current?.report ?? null
  const error = current?.error ?? null

  useEffect(() => {
    let cancelled = false
    loadAgentReport(createClient(), days, browserTimeZone())
      .then((r) => {
        if (!cancelled) setLoaded({ days, report: r, error: null })
      })
      .catch(() => {
        if (!cancelled) setLoaded({ days, report: null, error: t("loadFailed") })
      })
    return () => {
      cancelled = true
    }
  }, [days, t])

  function exportCsv() {
    if (!report) return
    try {
      const blob = new Blob([agentReportCsv(report)], { type: "text/csv;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `team-report-${days}d-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      toast.error(t("exportFailed"))
    }
  }

  const totals = report ? teamTotals(report.members) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <BarChart3 className="size-5 text-primary" aria-hidden />
            {t("title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v) as ReportRange)}>
            <TabsList aria-label={t("rangeLabel")}>
              {REPORT_RANGES.map((r) => (
                <TabsTrigger key={r} value={String(r)} className="px-2.5 text-xs">
                  {t(`range.${r}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!report || report.members.length === 0}>
            <Download className="size-4" />
            {t("export")}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!report && !error && (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      )}

      {report && totals && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={t("stats.assigned")} value={String(totals.assigned)} />
            <Stat label={t("stats.handled")} value={String(totals.chatsHandled)} />
            <Stat label={t("stats.replies")} value={String(totals.replies)} />
            <Stat
              label={t("stats.unassigned")}
              value={String(report.unassignedOpen)}
              tone={report.unassignedOpen > 0 ? "warn" : "normal"}
              icon={<Inbox className="size-4" aria-hidden />}
            />
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{t("cols.teammate")}</th>
                  <th className="px-3 py-3 text-right font-medium">{t("cols.assigned")}</th>
                  <th className="px-3 py-3 text-right font-medium">{t("cols.handled")}</th>
                  <th className="px-3 py-3 text-right font-medium">{t("cols.replies")}</th>
                  <th className="px-3 py-3 text-right font-medium">{t("cols.median")}</th>
                  <th className="px-3 py-3 text-right font-medium">{t("cols.p90")}</th>
                  <th className="px-3 py-3 text-right font-medium">
                    {t("cols.withinTarget", { minutes: report.replyTargetMinutes })}
                  </th>
                  <th className="px-4 py-3 text-right font-medium">{t("cols.openNow")}</th>
                </tr>
              </thead>
              <tbody>
                {report.members.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                      {t("empty")}
                    </td>
                  </tr>
                ) : (
                  report.members.map((m) => {
                    const missed = m.withinTarget != null && m.withinTarget < 0.8
                    return (
                      <tr key={m.userId} className="border-b border-border last:border-0">
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{m.name || t("unnamed")}</div>
                          <div className="text-xs text-muted-foreground">{m.role}</div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{m.assigned}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{m.chatsHandled}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{m.replies}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMinutes(m.medianMinutes)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMinutes(m.p90Minutes)}</td>
                        <td
                          className={cn(
                            "px-3 py-3 text-right tabular-nums",
                            missed ? "text-destructive" : "text-foreground",
                          )}
                        >
                          {formatPercent(m.withinTarget)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{m.openNow}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <CsatReport
            days={days}
            names={Object.fromEntries(report.members.map((m) => [m.userId, m.name || t("unnamed")]))}
          />

          <div className="flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>{t("footnote", { minutes: report.replyTargetMinutes })}</p>
            <Link href="/settings?tab=inbox" className="inline-flex items-center gap-1 text-primary hover:underline">
              <Settings2 className="size-3.5" aria-hidden />
              {t("settingsLink")}
            </Link>
          </div>
        </>
      )}
    </div>
  )
}

function Stat({
  label,
  value,
  tone = "normal",
  icon,
}: {
  label: string
  value: string
  tone?: "normal" | "warn"
  icon?: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "warn" ? "text-amber-600 dark:text-amber-400" : "text-foreground",
        )}
      >
        {value}
      </div>
    </div>
  )
}
