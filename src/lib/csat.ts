import type { InteractiveListPayload } from '@/lib/whatsapp/interactive';

/**
 * Satisfaction surveys (migration 076). After a chat is closed, the
 * customer gets one WhatsApp list message: "How did we do?" with five
 * answers. Each answer's id carries the survey id and the score, so the
 * webhook can record it without guessing.
 */

export const DEFAULT_CSAT_QUESTION =
  'Thanks for chatting with us. How would you rate the help you got today?';
export const DEFAULT_CSAT_THANKS = 'Thank you for your feedback. It helps us improve.';
export const DEFAULT_CSAT_DELAY_MINUTES = 5;

export const CSAT_SCORES = [5, 4, 3, 2, 1] as const;
export type CsatScore = (typeof CSAT_SCORES)[number];

export const CSAT_SCORE_LABEL: Record<CsatScore, string> = {
  5: 'Excellent',
  4: 'Good',
  3: 'Okay',
  2: 'Poor',
  1: 'Very poor',
};

const PREFIX = 'csat_';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function csatReplyId(surveyId: string, score: CsatScore): string {
  return `${PREFIX}${surveyId}_${score}`;
}

/** The survey and score from a tapped answer, or null for any other reply. */
export function parseCsatReplyId(id: string | null | undefined): { surveyId: string; score: CsatScore } | null {
  if (!id || !id.startsWith(PREFIX)) return null;
  const rest = id.slice(PREFIX.length);
  const cut = rest.lastIndexOf('_');
  if (cut < 0) return null;
  const surveyId = rest.slice(0, cut);
  const score = Number(rest.slice(cut + 1));
  if (!UUID.test(surveyId) || !(CSAT_SCORES as readonly number[]).includes(score)) return null;
  return { surveyId, score: score as CsatScore };
}

export function csatSurveyPayload(surveyId: string, question: string | null | undefined): InteractiveListPayload {
  return {
    kind: 'list',
    body: (question?.trim() || DEFAULT_CSAT_QUESTION).slice(0, 1024),
    button_label: 'Rate us',
    sections: [
      {
        rows: CSAT_SCORES.map((score) => ({
          id: csatReplyId(surveyId, score),
          title: CSAT_SCORE_LABEL[score],
          description: `${score} out of 5`,
        })),
      },
    ],
  };
}

export interface CsatRow {
  status: string;
  score: number | null;
  agent_id: string | null;
}

export interface CsatAgentSummary {
  agentId: string | null;
  answered: number;
  average: number | null;
  satisfied: number | null;
}

export interface CsatSummary {
  sent: number;
  answered: number;
  /** Share of sent surveys that were answered, 0 to 1. */
  responseRate: number | null;
  /** Mean score, 1 to 5. */
  average: number | null;
  /** Share of answers that were 4 or 5, 0 to 1. */
  satisfied: number | null;
  byAgent: CsatAgentSummary[];
}

function summarise(scores: number[]) {
  if (scores.length === 0) return { average: null, satisfied: null };
  const sum = scores.reduce((a, b) => a + b, 0);
  return {
    average: Math.round((sum / scores.length) * 10) / 10,
    satisfied: scores.filter((s) => s >= 4).length / scores.length,
  };
}

export function summariseCsat(rows: CsatRow[]): CsatSummary {
  const delivered = rows.filter((r) => r.status === 'sent' || r.status === 'answered');
  const answeredRows = rows.filter((r) => r.status === 'answered' && typeof r.score === 'number');
  const scores = answeredRows.map((r) => r.score as number);
  const byAgentMap = new Map<string | null, number[]>();
  for (const r of answeredRows) {
    const list = byAgentMap.get(r.agent_id) ?? [];
    list.push(r.score as number);
    byAgentMap.set(r.agent_id, list);
  }
  const byAgent = [...byAgentMap.entries()]
    .map(([agentId, list]) => ({ agentId, answered: list.length, ...summarise(list) }))
    .sort((a, b) => b.answered - a.answered);
  return {
    sent: delivered.length,
    answered: answeredRows.length,
    responseRate: delivered.length ? answeredRows.length / delivered.length : null,
    ...summarise(scores),
    byAgent,
  };
}
