import { describe, expect, it } from 'vitest';

import { csatReplyId, csatSurveyPayload, parseCsatReplyId, summariseCsat, DEFAULT_CSAT_QUESTION } from './csat';
import { validateInteractivePayload } from '@/lib/whatsapp/interactive';

const ID = '3f2b7a1c-1d2e-4f5a-8b9c-0a1b2c3d4e5f';

describe('survey reply ids', () => {
  it('round-trip the survey and score', () => {
    expect(parseCsatReplyId(csatReplyId(ID, 4))).toEqual({ surveyId: ID, score: 4 });
  });

  it('ignore other replies and bad values', () => {
    expect(parseCsatReplyId('menu_1')).toBeNull();
    expect(parseCsatReplyId(`csat_${ID}_9`)).toBeNull();
    expect(parseCsatReplyId('csat_not-a-uuid_3')).toBeNull();
    expect(parseCsatReplyId(null)).toBeNull();
  });
});

describe('survey message', () => {
  it('is a valid WhatsApp list with five answers, best first', () => {
    const payload = csatSurveyPayload(ID, '  ');
    expect(validateInteractivePayload(payload)).toEqual({ ok: true });
    expect(payload.body).toBe(DEFAULT_CSAT_QUESTION);
    const rows = payload.sections[0].rows;
    expect(rows.map((r) => parseCsatReplyId(r.id)?.score)).toEqual([5, 4, 3, 2, 1]);
  });

  it('uses the custom question', () => {
    expect(csatSurveyPayload(ID, 'How was your stay?').body).toBe('How was your stay?');
  });
});

describe('summariseCsat', () => {
  it('counts delivered and answered surveys, average and satisfied share, per teammate', () => {
    const s = summariseCsat([
      { status: 'answered', score: 5, agent_id: 'a' },
      { status: 'answered', score: 4, agent_id: 'a' },
      { status: 'answered', score: 2, agent_id: 'b' },
      { status: 'sent', score: null, agent_id: 'b' },
      { status: 'failed', score: null, agent_id: 'b' },
    ]);
    expect(s.sent).toBe(4);
    expect(s.answered).toBe(3);
    expect(s.responseRate).toBe(0.75);
    expect(s.average).toBe(3.7);
    expect(s.satisfied).toBeCloseTo(2 / 3);
    expect(s.byAgent[0]).toEqual({ agentId: 'a', answered: 2, average: 4.5, satisfied: 1 });
  });

  it('handles no data', () => {
    expect(summariseCsat([])).toMatchObject({ sent: 0, answered: 0, responseRate: null, average: null });
  });
});
