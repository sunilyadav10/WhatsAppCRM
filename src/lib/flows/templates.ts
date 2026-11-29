/**
 * Starter flow templates.
 *
 * Three pre-canned flows users can clone with one click instead of
 * building from scratch. Each template is a plain JS object describing
 * the same shape `/api/flows` PUT accepts — name, trigger config,
 * entry_node_id, fallback_policy, nodes[] — keyed by a stable
 * `slug`.
 *
 * The clone path (`/api/flows` POST with `template_slug`) creates a
 * NEW flow_row + flow_nodes rows for the user. `node_key`s are kept
 * verbatim (they're stable strings, not UUIDs, so cloning never
 * needs to rewrite edge references).
 *
 * Choosing a single static module over a DB-backed gallery for v1
 * because: (a) the set is small and changes with code releases, not
 * data; (b) keeps templates portable across self-hosted instances
 * without migrations; (c) editing in source is the lowest-friction
 * way to add the next template.
 */

import type {
  CollectInputNodeConfig,
  ConditionNodeConfig,
  HandoffNodeConfig,
  KeywordTriggerConfig,
  SendButtonsNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
  StartNodeConfig,
} from "./types";
import { getT } from "@/lib/i18n/translate";
import type { LibraryTags } from "@/lib/library/tags";

export type FlowTemplateNodeType =
  | "start"
  | "send_message"
  | "send_buttons"
  | "send_list"
  | "collect_input"
  | "condition"
  | "set_tag"
  | "handoff"
  | "end";

export interface FlowTemplateNode {
  node_key: string;
  node_type: FlowTemplateNodeType;
  config:
    | StartNodeConfig
    | SendMessageNodeConfig
    | SendButtonsNodeConfig
    | SendListNodeConfig
    | CollectInputNodeConfig
    | ConditionNodeConfig
    | HandoffNodeConfig
    | Record<string, unknown>;
}

export interface FlowTemplate extends LibraryTags {
  slug: string;
  name: string;
  description: string;
  /** Used by the gallery to surface a relevant icon. lucide-react name. */
  icon: "MessageSquare" | "HelpCircle" | "UserPlus" | "UtensilsCrossed" | "BedDouble" | "IdCard";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: KeywordTriggerConfig | Record<string, unknown>;
  entry_node_id: string;
  nodes: FlowTemplateNode[];
}

const t = getT("StarterFlows");

/** Comma-separated keyword list from the catalogue → trimmed array. */
function keywords(key: string): string[] {
  return t(key)
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

// ============================================================
// 1. Welcome menu — the example from the owner's brief
// ============================================================
const WELCOME_MENU: FlowTemplate = {
  slug: "welcome_menu",
  industries: ["general"],
  uses: ["welcome", "support"],
  name: t("welcome_menu.name"),
  description: t("welcome_menu.description"),
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: { keywords: keywords("welcome_menu.keywords"), match_type: "contains" },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "welcome" },
    },
    {
      node_key: "welcome",
      node_type: "send_buttons",
      config: {
        text: t("welcome_menu.text"),
        footer_text: t("welcome_menu.footer"),
        buttons: [
          {
            reply_id: "existing",
            title: t("welcome_menu.existingButton"),
            next_node_key: "existing_handoff",
          },
          {
            reply_id: "new",
            title: t("welcome_menu.newButton"),
            next_node_key: "new_handoff",
          },
        ],
      } as SendButtonsNodeConfig,
    },
    {
      node_key: "existing_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.existingNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "new_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.newNote"),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 2. FAQ bot — list-message answers, fully automated
// ============================================================
const FAQ_BOT: FlowTemplate = {
  slug: "faq_bot",
  industries: ["general"],
  uses: ["support"],
  name: t("faq_bot.name"),
  description: t("faq_bot.description"),
  icon: "HelpCircle",
  trigger_type: "keyword",
  trigger_config: {
    keywords: keywords("faq_bot.keywords"),
    match_type: "contains",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "topics" },
    },
    {
      node_key: "topics",
      node_type: "send_list",
      config: {
        text: t("faq_bot.text"),
        button_label: t("faq_bot.buttonLabel"),
        sections: [
          {
            title: t("faq_bot.commonSection"),
            rows: [
              {
                reply_id: "hours",
                title: t("faq_bot.hoursRow"),
                next_node_key: "answer_hours",
              },
              {
                reply_id: "pricing",
                title: t("faq_bot.pricingRow"),
                next_node_key: "answer_pricing",
              },
              {
                reply_id: "refunds",
                title: t("faq_bot.refundsRow"),
                next_node_key: "answer_refunds",
              },
            ],
          },
          {
            title: t("faq_bot.otherSection"),
            rows: [
              {
                reply_id: "human",
                title: t("faq_bot.humanRow"),
                next_node_key: "human_handoff",
              },
            ],
          },
        ],
      } as SendListNodeConfig,
    },
    {
      node_key: "answer_hours",
      node_type: "send_message",
      config: {
        text: t("faq_bot.hoursAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_pricing",
      node_type: "send_message",
      config: {
        text: t("faq_bot.pricingAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_refunds",
      node_type: "send_message",
      config: {
        text: t("faq_bot.refundsAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "human_handoff",
      node_type: "handoff",
      config: {
        note: t("faq_bot.humanNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "end",
      node_type: "end",
      config: {},
    },
  ],
};

// ============================================================
// 3. Lead capture — collect_input chain, ends in a handoff
// ============================================================
const LEAD_CAPTURE: FlowTemplate = {
  slug: "lead_capture",
  industries: ["general"],
  uses: ["sales"],
  name: t("lead_capture.name"),
  description: t("lead_capture.description"),
  icon: "UserPlus",
  trigger_type: "first_inbound_message",
  trigger_config: {},
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "intro" },
    },
    {
      node_key: "intro",
      node_type: "send_message",
      config: {
        text: t("lead_capture.intro"),
        next_node_key: "ask_name",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "ask_name",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askName"),
        var_key: "name",
        next_node_key: "ask_email",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_email",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askEmail", { name: "{{vars.name}}" }),
        var_key: "email",
        next_node_key: "ask_company",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_company",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askCompany"),
        var_key: "company",
        next_node_key: "handoff",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        note: t("lead_capture.handoffNote", {
          name: "{{vars.name}}",
          email: "{{vars.email}}",
          company: "{{vars.company}}",
        }),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// Industry starters: ask a few questions, then hand the chat to a
// teammate with every answer in the note so nobody has to re-ask.
// ============================================================

interface Question {
  key: string;
  var_key: string;
}

function questionFlow(args: {
  slug: string;
  icon: FlowTemplate["icon"];
  industries: LibraryTags["industries"];
  uses: LibraryTags["uses"];
  questions: Question[];
}): FlowTemplate {
  const { slug, questions } = args;
  const vars = Object.fromEntries(questions.map((q) => [q.var_key, `{{vars.${q.var_key}}}`]));
  const nodes: FlowTemplateNode[] = [
    { node_key: "start", node_type: "start", config: { next_node_key: "intro" } },
    {
      node_key: "intro",
      node_type: "send_message",
      config: { text: t(`${slug}.intro`), next_node_key: questions[0].var_key } as SendMessageNodeConfig,
    },
    ...questions.map((q, i) => ({
      node_key: q.var_key,
      node_type: "collect_input" as const,
      config: {
        prompt_text: t(`${slug}.${q.key}`),
        var_key: q.var_key,
        next_node_key: questions[i + 1]?.var_key ?? "thanks",
      } as CollectInputNodeConfig,
    })),
    {
      node_key: "thanks",
      node_type: "send_message",
      config: { text: t(`${slug}.thanks`), next_node_key: "handoff" } as SendMessageNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: { note: t(`${slug}.handoffNote`, vars) } as HandoffNodeConfig,
    },
  ];
  return {
    slug,
    industries: args.industries,
    uses: args.uses,
    name: t(`${slug}.name`),
    description: t(`${slug}.description`),
    icon: args.icon,
    trigger_type: "keyword",
    trigger_config: { keywords: keywords(`${slug}.keywords`), match_type: "contains" },
    entry_node_id: "start",
    nodes,
  };
}

const RESTAURANT_TABLE_BOOKING = questionFlow({
  slug: "restaurant_table_booking",
  icon: "UtensilsCrossed",
  industries: ["restaurant"],
  uses: ["reservation"],
  questions: [
    { key: "askDate", var_key: "date" },
    { key: "askTime", var_key: "time" },
    { key: "askGuests", var_key: "guests" },
    { key: "askName", var_key: "name" },
  ],
});

const HOTEL_ROOM_BOOKING = questionFlow({
  slug: "hotel_room_booking",
  icon: "BedDouble",
  industries: ["hotel"],
  uses: ["booking", "sales"],
  questions: [
    { key: "askCheckIn", var_key: "check_in" },
    { key: "askCheckOut", var_key: "check_out" },
    { key: "askGuests", var_key: "guests" },
    { key: "askRequests", var_key: "requests" },
  ],
});

const HOTEL_GUEST_PROFILE = questionFlow({
  slug: "hotel_guest_profile",
  icon: "IdCard",
  industries: ["hotel"],
  uses: ["profile"],
  questions: [
    { key: "askName", var_key: "name" },
    { key: "askArrival", var_key: "arrival_time" },
    { key: "askBed", var_key: "bed" },
    { key: "askDiet", var_key: "diet" },
    { key: "askOccasion", var_key: "occasion" },
  ],
});

// ============================================================
// Registry
// ============================================================

const TEMPLATES: Record<string, FlowTemplate> = {
  welcome_menu: WELCOME_MENU,
  faq_bot: FAQ_BOT,
  lead_capture: LEAD_CAPTURE,
  restaurant_table_booking: RESTAURANT_TABLE_BOOKING,
  hotel_room_booking: HOTEL_ROOM_BOOKING,
  hotel_guest_profile: HOTEL_GUEST_PROFILE,
};

export function getFlowTemplate(slug: string): FlowTemplate | null {
  return TEMPLATES[slug] ?? null;
}

export function listFlowTemplates(): FlowTemplate[] {
  return Object.values(TEMPLATES);
}
