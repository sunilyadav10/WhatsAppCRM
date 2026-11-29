"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"

import {
  AutomationBuilder,
  type BuilderInitial,
  type BuilderStep,
} from "@/components/automations/automation-builder"
import { AUTOMATION_TEMPLATES, type TemplateSlug } from "@/lib/automations/templates"
import { browserTimeZone, withConditionTimezone } from "@/lib/automations/time-of-day"
import type { AutomationStepType, AutomationTriggerType } from "@/types"
import { AI_AUTOMATION_DRAFT_KEY } from "@/components/ai/build-with-ai-dialog"
import type { AutomationDraft, AutomationDraftStep } from "@/lib/ai/build-draft"

// `useSearchParams` requires a Suspense boundary or the production build
// bails to CSR and errors out. Thin wrapper supplies it; the inner
// component reads the `?template=` query string.
export default function NewAutomationPage() {
  return (
    <Suspense fallback={null}>
      <NewAutomationPageInner />
    </Suspense>
  )
}

function NewAutomationPageInner() {
  const params = useSearchParams()
  const template = params.get("template") as TemplateSlug | null
  const fromAi = params.get("draft") === "ai"
  // A Build with AI draft is handed over in sessionStorage (it can be
  // larger than a URL should carry). Read it after mount so the server
  // render and the first client render match, then open the builder.
  const [aiInitial, setAiInitial] = useState<BuilderInitial | null | undefined>(undefined)
  useEffect(() => {
    if (!fromAi) return
    let next: BuilderInitial | null = null
    try {
      const raw = sessionStorage.getItem(AI_AUTOMATION_DRAFT_KEY)
      if (raw) {
        next = fromAiDraft(JSON.parse(raw) as AutomationDraft)
        sessionStorage.removeItem(AI_AUTOMATION_DRAFT_KEY)
      }
    } catch {
      next = null
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of browser-only storage
    setAiInitial(next)
  }, [fromAi])

  const initial: BuilderInitial = useMemo(() => {
    if (template && AUTOMATION_TEMPLATES[template]) {
      const t = AUTOMATION_TEMPLATES[template]
      const steps = expandFromSeeds(
        t.steps.map((seed, idx) => ({
          index: idx,
          step_type: seed.step_type,
          step_config: withConditionTimezone(
            seed.step_config as Record<string, unknown>,
            browserTimeZone(),
          ),
          branch: seed.branch ?? null,
          parent_index: seed.parent_index ?? null,
        })),
      )
      return {
        name: t.name,
        description: t.description,
        trigger_type: t.trigger_type,
        trigger_config: t.trigger_config as Record<string, unknown>,
        is_active: false,
        steps,
      }
    }
    return {
      name: "",
      description: "",
      trigger_type: "new_message_received" as AutomationTriggerType,
      trigger_config: {},
      is_active: false,
      steps: [],
    }
  }, [template])

  if (fromAi) {
    if (aiInitial === undefined) return null
    return <AutomationBuilder key="ai-draft" initial={aiInitial ?? initial} />
  }
  return <AutomationBuilder initial={initial} />
}

function fromAiDraft(d: AutomationDraft): BuilderInitial | null {
  if (!d || !Array.isArray(d.steps)) return null
  const convert = (steps: AutomationDraftStep[]): BuilderStep[] =>
    steps.map((s) => ({
      cid: uid(),
      step_type: s.step_type as AutomationStepType,
      step_config: s.step_config ?? {},
      branches:
        s.step_type === "condition"
          ? { yes: convert(s.branches?.yes ?? []), no: convert(s.branches?.no ?? []) }
          : undefined,
    }))
  return {
    name: d.name ?? "",
    description: d.description ?? "",
    trigger_type: (d.trigger_type as AutomationTriggerType) ?? "new_message_received",
    trigger_config: d.trigger_config ?? {},
    is_active: false,
    steps: convert(d.steps),
  }
}

interface SeedRow {
  index: number
  step_type: AutomationStepType
  step_config: Record<string, unknown>
  branch: "yes" | "no" | null
  parent_index: number | null
}

function uid(): string {
  return (
    "c_" +
    (typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36))
  )
}

/** Template seeds are flat with parent_index references. Expand into the
 *  builder's nested tree, preserving order within each scope. */
function expandFromSeeds(rows: SeedRow[]): BuilderStep[] {
  const nodes: BuilderStep[] = rows.map((r) => ({
    cid: uid(),
    step_type: r.step_type,
    step_config: r.step_config,
    branches:
      r.step_type === "condition" ? { yes: [], no: [] } : undefined,
  }))
  const roots: BuilderStep[] = []
  rows.forEach((r, i) => {
    if (r.parent_index == null) {
      roots.push(nodes[i])
      return
    }
    const parent = nodes[r.parent_index]
    if (!parent.branches) parent.branches = { yes: [], no: [] }
    parent.branches[r.branch ?? "yes"].push(nodes[i])
  })
  return roots
}
