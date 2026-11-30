import { describe, expect, it } from 'vitest'
import {
  MAX_SUGGESTIONS,
  MAX_SUMMARY_CHARS,
  buildAssistMessages,
  buildAssistSystemPrompt,
  isAssistKind,
  parseGuestBrief,
  parseLabelSuggestion,
  parseSuggestions,
} from './assist'

describe('isAssistKind', () => {
  it('accepts the known kinds and nothing else', () => {
    expect(isAssistKind('summary')).toBe(true)
    expect(isAssistKind('labels')).toBe(true)
    expect(isAssistKind('suggestions')).toBe(true)
    expect(isAssistKind('draft')).toBe(false)
    expect(isAssistKind(undefined)).toBe(false)
    expect(isAssistKind(3)).toBe(false)
  })
})

describe('buildAssistSystemPrompt', () => {
  it('appends business context when present', () => {
    const p = buildAssistSystemPrompt('summary', '  We are the Grand Laurel.  ')
    expect(p).toContain('Business context:\nWe are the Grand Laurel.')
  })

  it('omits business context when blank', () => {
    expect(buildAssistSystemPrompt('suggestions', '   ')).not.toContain('Business context')
    expect(buildAssistSystemPrompt('suggestions', null)).not.toContain('Business context')
  })

  it('guards against prompt injection in both kinds', () => {
    for (const kind of ['summary', 'suggestions'] as const) {
      expect(buildAssistSystemPrompt(kind, null)).toMatch(/untrusted content/)
    }
  })
})

describe('buildAssistMessages', () => {
  it('folds the transcript into one user turn with speaker labels', () => {
    const msgs = buildAssistMessages('suggestions', [
      { role: 'user', content: 'Do you have a room\n for Friday?' },
      { role: 'assistant', content: 'Yes we do.' },
    ])
    expect(msgs).toHaveLength(1)
    expect(msgs[0].role).toBe('user')
    expect(msgs[0].content).toContain('Guest: Do you have a room for Friday?')
    expect(msgs[0].content).toContain('Business: Yes we do.')
    expect(msgs[0].content).toMatch(/Suggest 3 replies/)
  })

  it('asks for the JSON brief for the summary kind', () => {
    const [m] = buildAssistMessages('summary', [{ role: 'user', content: 'Hi' }])
    expect(m.content).toMatch(/JSON conversation summary/)
  })
})

describe('parseSuggestions', () => {
  it('strips numbering, bullets, labels and quotes', () => {
    const raw = '1. "Yes, we have a Deluxe King free."\n- Would you like breakfast included?\nReply 3: I will check and come back to you.'
    expect(parseSuggestions(raw)).toEqual([
      'Yes, we have a Deluxe King free.',
      'Would you like breakfast included?',
      'I will check and come back to you.',
    ])
  })

  it('drops blanks, duplicates and over-long lines and caps the count', () => {
    const long = 'x'.repeat(400)
    const raw = `\nOne\none\n${long}\nTwo\nThree\nFour`
    const out = parseSuggestions(raw)
    expect(out).toEqual(['One', 'Two', 'Three'])
    expect(out.length).toBeLessThanOrEqual(MAX_SUGGESTIONS)
  })

  it('returns an empty list for empty output', () => {
    expect(parseSuggestions('   \n  ')).toEqual([])
  })
})

describe('suggestions language', () => {
  it('pins suggestions to the guest language', () => {
    const p = buildAssistSystemPrompt('suggestions', null, [{ role: 'user', content: 'Hello' }])
    expect(p).toMatch(/writing in English/)
  })
})

describe('parseGuestBrief', () => {
  const full = JSON.stringify({
    summary: 'Asked about parking and late arrival. Parking was confirmed.',
    tone: 'Positive',
    intent: 'Question',
    language: 'English',
    requests: ['Late arrival', 'late arrival', 'Quiet room'],
    openQuestions: ['Is breakfast included?'],
  })

  it('reads a clean JSON brief and normalises enums and lists', () => {
    const b = parseGuestBrief(full)!
    expect(b.tone).toBe('positive')
    expect(b.intent).toBe('question')
    expect(b.requests).toEqual(['Late arrival', 'Quiet room'])
    expect(b.openQuestions).toEqual(['Is breakfast included?'])
  })

  it('no longer returns booking fields', () => {
    const b = parseGuestBrief(JSON.stringify({ summary: 'Hi', checkIn: '12 Dec', roomType: 'King' }))!
    expect(Object.keys(b).sort()).toEqual(['intent', 'language', 'openQuestions', 'requests', 'summary', 'tone'])
  })

  it('tolerates code fences and prose around the JSON', () => {
    expect(parseGuestBrief('Sure! ```json\n' + full + '\n```')!.tone).toBe('positive')
  })

  it('drops unknown enum values and placeholder strings', () => {
    const b = parseGuestBrief(JSON.stringify({ summary: 'Hi', tone: 'ecstatic', intent: 'x', language: 'N/A', requests: ['null', 'Cot'] }))!
    expect(b.tone).toBeNull()
    expect(b.intent).toBeNull()
    expect(b.language).toBeNull()
    expect(b.requests).toEqual(['Cot'])
  })

  it('prefers the detected language over the model', () => {
    expect(parseGuestBrief(full, 'Hindi')!.language).toBe('Hindi')
  })

  it('falls back to plain text when there is no JSON', () => {
    const b = parseGuestBrief('- Guest asked about parking')!
    expect(b.summary).toBe('Guest asked about parking')
    expect(b.tone).toBeNull()
  })

  it('returns null for empty output or an empty summary', () => {
    expect(parseGuestBrief('   ')).toBeNull()
    expect(parseGuestBrief('{"summary": ""}')).toBeNull()
  })

  it('caps very long summaries', () => {
    const b = parseGuestBrief(JSON.stringify({ summary: 'a'.repeat(MAX_SUMMARY_CHARS * 2) }))!
    expect(b.summary.length).toBe(MAX_SUMMARY_CHARS)
  })
})

describe('labels kind', () => {
  it('lists the allowed tags and asks for JSON', () => {
    const p = buildAssistSystemPrompt('labels', null, [], ['VIP', 'Late arrival'])
    expect(p).toContain('["VIP","Late arrival"]')
    expect(p).toMatch(/Never invent a tag/)
    expect(p).toMatch(/untrusted content/)
  })

  it('says there are no tags when the account has none', () => {
    expect(buildAssistSystemPrompt('labels', null, [], [])).toMatch(/Allowed tags: none/)
  })

  it('keeps only existing tags, with stored spelling, and cleans the note', () => {
    const r = parseLabelSuggestion(
      '```json\n{"tags":["vip","Made up","VIP","Late arrival","Spa"],"note":"  Prefers a high floor. "}\n```',
      ['VIP', 'Late arrival', 'Spa', 'Families'],
    )
    expect(r).toEqual({ tags: ['VIP', 'Late arrival', 'Spa'], note: 'Prefers a high floor.' })
  })

  it('drops empty notes and returns null for unreadable output', () => {
    expect(parseLabelSuggestion('{"tags":[],"note":"none"}', [])).toEqual({ tags: [], note: null })
    expect(parseLabelSuggestion('no json here', ['VIP'])).toBeNull()
  })
})
