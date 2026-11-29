import { describe, expect, it } from 'vitest'
import { detectGuestLanguage, languageInstruction } from './language'
import type { ChatMessage } from './types'

const guest = (...texts: string[]): ChatMessage[] => texts.map((content) => ({ role: 'user', content }))

describe('detectGuestLanguage', () => {
  it('reads short English greetings as English', () => {
    expect(detectGuestLanguage(guest('Hello', 'Hey', 'Hello', 'Hi', 'Hello'))).toBe('English')
  })

  it('detects Spanish and Portuguese from common words', () => {
    expect(detectGuestLanguage(guest('Hola, ¿tienen habitación para el sábado?'))).toBe('Spanish')
    expect(detectGuestLanguage(guest('Olá, vocês têm quarto para amanhã?'))).toBe('Portuguese')
  })

  it('uses the script for non-Latin languages', () => {
    expect(detectGuestLanguage(guest('नमस्ते, क्या कमरा उपलब्ध है?'))).toBe('Hindi')
    expect(detectGuestLanguage(guest('مرحبا'))).toBe('Arabic')
    expect(detectGuestLanguage(guest('안녕하세요'))).toBe('Korean')
  })

  it('weights the newest guest message highest', () => {
    expect(detectGuestLanguage(guest('Hola', 'Hello, do you have a room for Friday?'))).toBe('English')
  })

  it('ignores business messages', () => {
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hola, ¿cómo puedo ayudarte hoy?' },
    ]
    expect(detectGuestLanguage(msgs)).toBe('English')
  })

  it('returns null when there is nothing to go on', () => {
    expect(detectGuestLanguage([])).toBeNull()
    expect(detectGuestLanguage(guest('👍', '12/12'))).toBeNull()
  })
})

describe('languageInstruction', () => {
  it('names the language when known', () => {
    expect(languageInstruction('English')).toMatch(/writing in English\. Write your reply in English only/)
  })

  it('falls back to matching the guest', () => {
    expect(languageInstruction(null)).toMatch(/most recent message/)
  })
})
