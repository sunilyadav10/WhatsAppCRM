"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Loader2, Settings2, Star } from "lucide-react"
import { useTranslations } from "next-intl"

import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/hooks/use-auth"
import { summariseCsat, type CsatRow, type CsatSummary } from "@/lib/csat"
import { formatPercent } from "@/lib/reports/agent-report"
import { cn } from "@/lib/utils"

/** Satisfaction survey results for the chosen period, overall and per teammate. */
export function CsatReport({ days, names }: { days: number; names: Record<string, string> }) {
  const t = useTranslations("Reports.csat")
  const { accountId } = useAuth()
  const [loaded, setLoaded] = useState<{ key: string; summary: CsatSummary | null; failed: boolean } | null>(null)
  const key = `${accountId}:${days}`
  const current = loaded?.key === key ? loaded : null

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    const since = new Date(Date.now() - days * 86_400_000).toISOString()
    void createClient()
      .from("csat_surveys")
      .select("status, score, agent_id")
      .eq("account_id", accountId)
      .gte("created_at", since)
      .limit(10000)
      .then(({ data, error }) => {
        if (cancelled) return
        setLoaded({
          key: `${accountId}:${days}`,
          summary: error ? null : summariseCsat((data ?? []) as CsatRow[]),
          failed: !!error,
        })
      })
    return () => {
      cancelled = true
    }
  }, [accountId, days])

  return (
    <section className="space-y-3" aria-labelledby="csat-heading">
      <div className="flex items-center justify-between gap-2">
        <h2 id="csat-heading" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Star className="size-4 text-primary" aria-hidden />
          {t("title")}
        </h2>
        <Link href="/settings?tab=inbox" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <Settings2 className="size-3.5" aria-hidden />
          {t("settingsLink")}
        </Link>
      </div>

      {!current ? (
        <div className="flex h-24 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : current.failed || !current.summary ? (
        <p className="text-sm text-destructive">{t("loadFailed")}</p>
      ) : current.summary.sent === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={t("average")} value={current.summary.average != null ? `${current.summary.average.toFixed(1)} / 5` : "-"} />
            <Tile
              label={t("satisfied")}
              value={formatPercent(current.summary.satisfied)}
              tone={current.summary.satisfied != null && current.summary.satisfied < 0.7 ? "warn" : "normal"}
            />
            <Tile label={t("answered")} value={`${current.summary.answered} / ${current.summary.sent}`} />
            <Tile label={t("responseRate")} value={formatPercent(current.summary.responseRate)} />
          </div>
          {current.summary.byAgent.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3 font-medium">{t("cols.teammate")}</th>
                    <th className="px-3 py-3 text-right font-medium">{t("cols.answers")}</th>
                    <th className="px-3 py-3 text-right font-medium">{t("cols.average")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("cols.satisfied")}</th>
                  </tr>
                </thead>
                <tbody>
                  {current.summary.byAgent.map((a) => (
                    <tr key={a.agentId ?? "none"} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 text-foreground">
                        {a.agentId ? names[a.agentId] || t("formerMember") : t("unassigned")}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{a.answered}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{a.average?.toFixed(1) ?? "-"}</td>
                      <td
                        className={cn(
                          "px-4 py-3 text-right tabular-nums",
                          a.satisfied != null && a.satisfied < 0.7 ? "text-destructive" : "text-foreground",
                        )}
                      >
                        {formatPercent(a.satisfied)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Tile({ label, value, tone = "normal" }: { label: string; value: string; tone?: "normal" | "warn" }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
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
