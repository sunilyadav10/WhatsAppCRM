import type {
  AutomationStepConfig,
  AutomationStepType,
  AutomationTriggerConfig,
  AutomationTriggerType,
} from '@/types'
import { getT } from '@/lib/i18n/translate'
import type { LibraryTags } from '@/lib/library/tags'

export type TemplateSlug =
  | 'welcome_message'
  | 'lead_qualifier'
  | 'follow_up_reminder'
  | 'restaurant_table_booking'
  | 'restaurant_menu_hours'
  | 'hotel_room_enquiry'
  | 'hotel_special_request'

export interface TemplateStepSeed {
  step_type: AutomationStepType
  step_config: AutomationStepConfig
  branch?: 'yes' | 'no' | null
  /** Index (within this seed list) of the Condition parent, if nested. */
  parent_index?: number | null
}

export interface AutomationTemplateDefinition extends LibraryTags {
  slug: TemplateSlug
  name: string
  description: string
  trigger_type: AutomationTriggerType
  trigger_config: AutomationTriggerConfig
  steps: TemplateStepSeed[]
}

const t = getT('StarterAutomations')

/** Comma-separated keyword list from the catalogue → trimmed array. */
function keywords(key: string): string[] {
  return t(key)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
}

/**
 * Industry starter: when a customer's message contains one of the
 * keywords, reply with a ready message and hand the chat to a teammate.
 * Starts switched off so the wording can be adjusted first.
 */
function keywordReply(
  slug: TemplateSlug,
  industries: LibraryTags['industries'],
  uses: LibraryTags['uses'],
): AutomationTemplateDefinition {
  return {
    slug,
    industries,
    uses,
    name: t(`${slug}.name`),
    description: t(`${slug}.description`),
    trigger_type: 'keyword_match',
    trigger_config: { keywords: keywords(`${slug}.keywords`), match_type: 'contains' },
    steps: [
      { step_type: 'send_message', step_config: { text: t(`${slug}.text`) } },
      { step_type: 'assign_conversation', step_config: { mode: 'round_robin' } },
    ],
  }
}

export const AUTOMATION_TEMPLATES: Record<TemplateSlug, AutomationTemplateDefinition> = {
  welcome_message: {
    slug: 'welcome_message',
    industries: ['general'],
    uses: ['welcome'],
    name: t('welcome_message.name'),
    description: t('welcome_message.description'),
    // first_inbound_message (added in PR #33) catches both brand-new
    // contacts AND manually-added/imported contacts on their first-ever
    // reply, which is what a user setting up a "welcome" automation
    // almost always wants. new_contact_created would miss the
    // manually-imported case.
    trigger_type: 'first_inbound_message',
    trigger_config: {},
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text: t('welcome_message.text'),
        },
      },
    ],
  },
  lead_qualifier: {
    slug: 'lead_qualifier',
    industries: ['general'],
    uses: ['sales'],
    name: t('lead_qualifier.name'),
    description: t('lead_qualifier.description'),
    trigger_type: 'keyword_match',
    trigger_config: {
      keywords: keywords('lead_qualifier.keywords'),
      match_type: 'contains',
    },
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text: t('lead_qualifier.text'),
        },
      },
      {
        step_type: 'wait',
        step_config: { amount: 10, unit: 'minutes' },
      },
      {
        step_type: 'assign_conversation',
        step_config: { mode: 'round_robin' },
      },
    ],
  },
  follow_up_reminder: {
    slug: 'follow_up_reminder',
    industries: ['general'],
    uses: ['sales', 'support'],
    name: t('follow_up_reminder.name'),
    description: t('follow_up_reminder.description'),
    trigger_type: 'new_message_received',
    trigger_config: {},
    steps: [
      {
        // 23 hours, not 24: a free-text message only goes through while
        // WhatsApp's 24-hour window from the customer's last message is
        // open. Restart keeps it to one nudge after the last message.
        step_type: 'wait',
        step_config: { amount: 23, unit: 'hours', restart: true },
      },
      {
        step_type: 'send_message',
        step_config: {
          text: t('follow_up_reminder.text'),
        },
      },
    ],
  },
  restaurant_table_booking: keywordReply('restaurant_table_booking', ['restaurant'], ['reservation']),
  restaurant_menu_hours: keywordReply('restaurant_menu_hours', ['restaurant'], ['support', 'sales']),
  hotel_room_enquiry: keywordReply('hotel_room_enquiry', ['hotel'], ['booking', 'sales']),
  hotel_special_request: keywordReply('hotel_special_request', ['hotel'], ['profile', 'reservation']),
}

export function getTemplate(slug: string): AutomationTemplateDefinition | null {
  return AUTOMATION_TEMPLATES[slug as TemplateSlug] ?? null
}
