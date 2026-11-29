import { describe, expect, it } from 'vitest'
import { LIBRARY_MESSAGE_TEMPLATES } from './message-templates'
import { INDUSTRIES, USES } from './tags'
import { validateTemplatePayload } from '@/lib/whatsapp/template-validators'

describe('library message templates', () => {
  it('have unique names', () => {
    const names = LIBRARY_MESSAGE_TEMPLATES.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('cover every industry', () => {
    for (const industry of INDUSTRIES) {
      expect(LIBRARY_MESSAGE_TEMPLATES.some((t) => t.industries.includes(industry))).toBe(true)
    }
  })

  for (const tpl of LIBRARY_MESSAGE_TEMPLATES) {
    describe(tpl.name, () => {
      it('passes the same checks as a hand-made template', () => {
        expect(() =>
          validateTemplatePayload({
            name: tpl.name,
            category: tpl.category,
            language: 'en_US',
            body_text: tpl.body,
            footer_text: tpl.footer,
            buttons: tpl.buttons,
            sample_values: { body: tpl.samples },
          }),
        ).not.toThrow()
      })

      it('follows Meta review rules for variables', () => {
        const body = tpl.body.trim()
        expect(body.startsWith('{{')).toBe(false)
        expect(body.endsWith('}}')).toBe(false)
        expect(body).not.toMatch(/\}\}\s*\{\{/)
      })

      it('uses known tags', () => {
        expect(tpl.industries.length).toBeGreaterThan(0)
        expect(tpl.uses.length).toBeGreaterThan(0)
        tpl.industries.forEach((i) => expect(INDUSTRIES).toContain(i))
        tpl.uses.forEach((u) => expect(USES).toContain(u))
      })
    })
  }
})
