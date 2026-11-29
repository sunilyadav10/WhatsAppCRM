import { describe, expect, it } from 'vitest'
import { AUTOMATION_TEMPLATES } from '@/lib/automations/templates'
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from '@/lib/automations/validate'
import { listFlowTemplates } from '@/lib/flows/templates'
import { validateFlowForActivation } from '@/lib/flows/validate'
import { INDUSTRIES, USES } from './tags'

function knownTags(item: { industries: readonly string[]; uses: readonly string[] }) {
  expect(item.industries.length).toBeGreaterThan(0)
  expect(item.uses.length).toBeGreaterThan(0)
  item.industries.forEach((i) => expect(INDUSTRIES).toContain(i))
  item.uses.forEach((u) => expect(USES).toContain(u))
}

describe('automation starters', () => {
  for (const tpl of Object.values(AUTOMATION_TEMPLATES)) {
    it(`${tpl.slug} is tagged and would pass activation checks`, () => {
      knownTags(tpl)
      expect(tpl.name).not.toMatch(/^StarterAutomations\./)
      expect(validateTriggerForActivation(tpl.trigger_type, tpl.trigger_config)).toEqual([])
      const steps = tpl.steps.map((s) => ({
        step_type: s.step_type,
        step_config: s.step_config as Record<string, unknown>,
      }))
      expect(validateStepsForActivation(steps)).toEqual([])
    })
  }

  it('include restaurant and hotel starters', () => {
    const all = Object.values(AUTOMATION_TEMPLATES)
    expect(all.some((a) => a.industries.includes('restaurant'))).toBe(true)
    expect(all.some((a) => a.industries.includes('hotel'))).toBe(true)
  })
})

describe('flow starters', () => {
  for (const tpl of listFlowTemplates()) {
    it(`${tpl.slug} is tagged and would pass activation checks`, () => {
      knownTags(tpl)
      const issues = validateFlowForActivation(
        {
          name: tpl.name,
          trigger_type: tpl.trigger_type,
          trigger_config: tpl.trigger_config as Record<string, unknown>,
          entry_node_id: tpl.entry_node_id,
        },
        tpl.nodes.map((n) => ({ ...n, config: n.config as Record<string, unknown> })),
      )
      expect(issues.filter((i) => i.severity === 'error')).toEqual([])
    })
  }

  it('put every collected answer into the hand-off note', () => {
    for (const tpl of listFlowTemplates().filter((f) => !f.industries.includes('general'))) {
      const note = String(
        (tpl.nodes.find((n) => n.node_type === 'handoff')?.config as { note?: string })?.note,
      )
      for (const n of tpl.nodes.filter((n) => n.node_type === 'collect_input')) {
        const key = (n.config as { var_key: string }).var_key
        expect(note).toContain(`{{vars.${key}}}`)
      }
    }
  })
})
