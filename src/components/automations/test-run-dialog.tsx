"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { CheckCircle2, CircleSlash, FlaskConical, Loader2, XCircle } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/hooks/use-auth"
import { contactSearchFilter } from "@/lib/contacts/search-filter"
import { CONTACT_PICKER_LIMIT } from "@/lib/contacts/contact-picker"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import type { AutomationLogStepResult } from "@/types"

interface PickContact {
  id: string
  name: string | null
  phone: string | null
}

interface TestLog {
  id: string
  status: "success" | "partial" | "failed"
  error_message: string | null
  steps_executed: AutomationLogStepResult[] | null
}

/**
 * Run a saved automation now for one contact and show what each step
 * did. Messages are sent for real, so the dialog suggests testing on
 * your own number. Waits are skipped.
 */
export function TestRunDialog({
  automationId,
  open,
  onOpenChange,
}: {
  automationId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useTranslations("Automations.test")
  const tSteps = useTranslations("Automations.builder.steps")
  const { accountId } = useAuth()
  const [search, setSearch] = useState("")
  const [contacts, setContacts] = useState<PickContact[]>([])
  const [picked, setPicked] = useState<PickContact | null>(null)
  const [message, setMessage] = useState("")
  const [running, setRunning] = useState(false)
  const [log, setLog] = useState<TestLog | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    if (!open || !accountId) return
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      let query = createClient()
        .from("contacts")
        .select("id, name, phone")
        .eq("account_id", accountId)
        .order("name")
        .limit(CONTACT_PICKER_LIMIT)
      const filter = contactSearchFilter(search)
      if (filter) query = query.or(filter)
      const { data, error } = await query
      if (mine !== seq.current || error) return
      setContacts((data ?? []) as PickContact[])
    }, search ? 250 : 0)
    return () => clearTimeout(timer)
  }, [open, accountId, search])

  useEffect(() => {
    if (!open) {
      setLog(null)
      setRunning(false)
    }
  }, [open])

  async function run() {
    if (!picked) return
    setRunning(true)
    setLog(null)
    try {
      const res = await fetch(`/api/automations/${automationId}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact_id: picked.id, message_text: message }),
      })
      const body = (await res.json().catch(() => null)) as { log?: TestLog; error?: string } | null
      if (!res.ok) throw new Error(body?.error || t("failed"))
      setLog(body?.log ?? null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("failed"))
    } finally {
      setRunning(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FlaskConical className="size-4 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="test-contact-search">{t("contact")}</Label>
            <Input
              id="test-contact-search"
              placeholder={t("searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <ul className="max-h-40 overflow-y-auto rounded-md border border-border" role="listbox">
              {contacts.length === 0 ? (
                <li className="px-3 py-2 text-xs text-muted-foreground">{t("noContacts")}</li>
              ) : (
                contacts.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={picked?.id === c.id}
                      onClick={() => setPicked(c)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-muted",
                        picked?.id === c.id && "bg-primary/10 text-foreground",
                      )}
                    >
                      <span className="min-w-0 truncate">{c.name || c.phone}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.phone}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="test-message">{t("message")}</Label>
            <Textarea
              id="test-message"
              rows={2}
              maxLength={4096}
              placeholder={t("messagePlaceholder")}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("hint")}</p>
          </div>

          {log && (
            <div className="space-y-2 rounded-md border border-border p-3">
              <p
                className={cn(
                  "text-sm font-medium",
                  log.status === "failed" ? "text-destructive" : "text-foreground",
                )}
              >
                {t(`status.${log.status}`)}
              </p>
              <ol className="space-y-2">
                {(log.steps_executed ?? []).map((s, i) => {
                  const Icon =
                    s.status === "failed" ? XCircle : s.status === "skipped" ? CircleSlash : CheckCircle2
                  return (
                    <li key={`${s.step_id}-${i}`} className="flex min-w-0 items-start gap-2 text-sm">
                      <Icon
                        className={cn(
                          "mt-0.5 size-4 shrink-0",
                          s.status === "failed"
                            ? "text-destructive"
                            : s.status === "skipped"
                              ? "text-muted-foreground"
                              : "text-primary",
                        )}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="text-foreground">
                            {tSteps.has(s.step_type) ? tSteps(s.step_type) : s.step_type}
                          </span>
                          <span
                            className={cn(
                              "text-xs",
                              s.status === "failed" ? "text-destructive" : "text-muted-foreground",
                            )}
                          >
                            {t(`stepStatus.${s.status}`)}
                          </span>
                        </div>
                        {s.detail &&
                          (s.status === "failed" ? (
                            <p className="mt-0.5 break-all text-xs text-destructive">{s.detail}</p>
                          ) : (
                            <details className="mt-0.5 text-xs text-muted-foreground">
                              <summary className="cursor-pointer select-none hover:text-foreground">
                                {t("details")}
                              </summary>
                              <p className="mt-1 break-all font-mono">{s.detail}</p>
                            </details>
                          ))}
                      </div>
                    </li>
                  )
                })}
              </ol>
              {log.error_message && <p className="break-all text-xs text-destructive">{log.error_message}</p>}
              <Link
                href={`/automations/${automationId}/logs`}
                className="inline-block text-xs text-primary hover:underline"
              >
                {t("viewLogs")}
              </Link>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
            <Button onClick={() => void run()} disabled={!picked || running}>
              {running ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
              {t("run")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
