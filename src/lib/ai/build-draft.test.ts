import { describe, expect, it } from 'vitest'
import {
  BUILD_MAX_STEPS,
  buildAutomationPrompt,
  buildFlowPrompt,
  extractJson,
  sanitizeAutomationDraft,
  sanitizeFlowDraft,
  slugKey,
} from './build-draft'
import { validateStepsForActivation, validateTriggerForActivation } from '@/lib/automations/validate'
import { validateFlowForActivation } from '@/lib/flows/validate'

const resources = { tags: [{ id: 'tag-1', name: 'VIP' }, { id: 'tag-2', name: 'Complaint' }] }

describe('extractJson', () => {
  it('reads plain and fenced JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('Here:\n```json\n{"a":2}\n```')).toEqual({ a: 2 })
  })
  it('returns null for junk', () => {
    expect(extractJson('no json here')).toBeNull()
    expect(extractJson('{broken')).toBeNull()
  })
})

describe('prompts', () => {
  it('list tags by name only', () => {
    const p = buildAutomationPrompt(resources)
    expect(p).toContain('"VIP"')
    expect(p).not.toContain('tag-1')
    expect(buildFlowPrompt({ tags: [] })).toContain('no tags yet')
  })
})

describe('slugKey', () => {
  it('slugifies and falls back', () => {
    expect(slugKey('Ask Name!', 'x')).toBe('ask_name')
    expect(slugKey('', 'fallback')).toBe('fallback')
  })
})

describe('sanitizeAutomationDraft', () => {
  it('maps a full draft, matching tags by name and dropping unknown steps', () => {
    const d = sanitizeAutomationDraft(
      {
        name: 'Complaints',
        trigger: { type: 'keyword_match', keywords: ['refund', ''] },
        steps: [
          { type: 'ask_ai', output: 'save', instructions: 'Complaint? yes or no', save_as: 'is complaint' },
          {
            type: 'condition',
            if: { subject: 'variable', variable: 'is complaint', value: 'yes' },
            yes: [{ type: 'add_tag', tag: 'complaint' }, { type: 'assign_conversation' }],
            no: [{ type: 'ask_ai', output: 'reply', instructions: 'Answer them' }],
          },
          { type: 'send_webhook', url: 'http://evil' },
          { type: 'add_tag', tag: 'Unknown tag' },
        ],
      },
      resources,
    )!
    expect(d.trigger_type).toBe('keyword_match')
    expect(d.trigger_config).toEqual({ keywords: ['refund'], match_type: 'contains' })
    expect(d.steps.map((s) => s.step_type)).toEqual(['ask_ai', 'condition', 'add_tag'])
    expect(d.steps[0].step_config.var_key).toBe('is_complaint')
    expect(d.steps[1].step_config).toEqual({ subject: 'variable', operand: 'is_complaint', value: 'yes' })
    expect(d.steps[1].branches!.yes[0].step_config).toEqual({ tag_id: 'tag-2' })
    // Unknown tag names are left blank for the person to pick.
    expect(d.steps[2].step_config).toEqual({ tag_id: '' })
    expect(validateStepsForActivation(d.steps).map((i) => i.path)).toEqual(['steps[2].tag_id'])
    expect(validateTriggerForActivation(d.trigger_type, d.trigger_config)).toEqual([])
  })

  it('falls back to a safe trigger and caps the number of steps', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ type: 'send_message', text: `m${i}` }))
    const d = sanitizeAutomationDraft({ trigger: { type: 'time_based' }, steps: many }, resources)!
    expect(d.trigger_type).toBe('new_message_received')
    expect(d.steps).toHaveLength(BUILD_MAX_STEPS)
  })

  it('builds valid buttons and trims titles', () => {
    const d = sanitizeAutomationDraft(
      { steps: [{ type: 'send_buttons', text: 'Pick one', buttons: [{ title: 'A very long button title here' }, { title: 'B' }] }] },
      resources,
    )!
    const cfg = d.steps[0].step_config as { buttons: { id: string; title: string }[] }
    expect(cfg.buttons[0].title.length).toBeLessThanOrEqual(20)
    expect(validateStepsForActivation(d.steps)).toEqual([])
  })

  it('returns null when nothing usable came back', () => {
    expect(sanitizeAutomationDraft(null, resources)).toBeNull()
    expect(sanitizeAutomationDraft({ steps: [{ type: 'nope' }] }, resources)).toBeNull()
  })
})

describe('sanitizeFlowDraft', () => {
  it('adds a start node, rewrites keys and links, and passes validation', () => {
    const d = sanitizeFlowDraft(
      {
        name: 'Booking',
        trigger: { type: 'keyword', keywords: ['book'] },
        nodes: [
          { key: 'Ask Name', type: 'collect_input', prompt: 'Your name?', save_as: 'name', next: 'Ask Date' },
          { key: 'Ask Date', type: 'collect_input', prompt: 'Which date?', save_as: 'date', next: 'decide' },
          { key: 'decide', type: 'ask_ai', output: 'save', instructions: 'Is the date in the future? yes or no', save_as: 'ok', next: 'check' },
          { key: 'check', type: 'condition', subject: 'var', variable: 'ok', operator: 'contains', value: 'yes', if_true: 'team', if_false: 'bye' },
          { key: 'team', type: 'handoff', note: 'Booking for {{vars.name}} on {{vars.date}}' },
          { key: 'bye', type: 'end' },
          { key: 'media', type: 'send_media' },
        ],
      },
      resources,
    )!
    expect(d.nodes[0]).toEqual({ node_key: 'start', node_type: 'start', config: { next_node_key: 'ask_name' } })
    expect(d.nodes.map((n) => n.node_type)).not.toContain('send_media')
    expect(d.nodes.find((n) => n.node_key === 'ask_name')!.config.next_node_key).toBe('ask_date')
    expect(
      validateFlowForActivation(
        { name: d.name, trigger_type: d.trigger_type, trigger_config: d.trigger_config, entry_node_id: d.entry_node_id },
        d.nodes,
      ).filter((i) => i.severity === 'error'),
    ).toEqual([])
  })

  it('blanks links to nodes that do not exist', () => {
    const d = sanitizeFlowDraft({ nodes: [{ key: 'hi', type: 'send_message', text: 'Hi', next: 'ghost' }] }, resources)!
    expect(d.nodes[1].config.next_node_key).toBe('')
  })

  it('returns null without nodes', () => {
    expect(sanitizeFlowDraft({ nodes: [] }, resources)).toBeNull()
    expect(sanitizeFlowDraft('x', resources)).toBeNull()
  })
})
