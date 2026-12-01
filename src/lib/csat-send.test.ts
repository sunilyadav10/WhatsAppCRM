import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendInteractive: vi.fn(async () => ({ whatsapp_message_id: 'wamid' })),
}));
vi.mock('@/lib/automations/meta-send', () => ({ engineSendInteractive: mocks.sendInteractive }));
vi.mock('@/lib/api/v1/contacts', () => ({ resolveAuditUserId: async () => 'owner1' }));

import { recordCsatAnswer, sendDueCsatSurveys } from './csat-send';

const SURVEY = '3f2b7a1c-1d2e-4f5a-8b9c-0a1b2c3d4e5f';

type Call = { table: string; op: string; args: unknown[] };

/** A tiny query-builder fake: each table answers with the next queued result. */
function fakeDb(results: Record<string, unknown[]>, rpcData: unknown[] = []) {
  const calls: Call[] = [];
  const db = {
    rpc: vi.fn(async () => ({ data: rpcData, error: null })),
    from(table: string) {
      const chain: Record<string, unknown> = {};
      const rec = (op: string) => (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
      for (const op of ['insert', 'update', 'select', 'eq', 'in']) chain[op] = rec(op);
      const next = () => (results[table]?.shift() as object) ?? { data: null, error: null };
      chain.single = async () => next();
      chain.maybeSingle = async () => next();
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null });
      return chain;
    },
  };
  return { db, calls };
}

beforeEach(() => vi.clearAllMocks());

describe('sendDueCsatSurveys', () => {
  it('claims the chat, sends the list and marks it sent', async () => {
    const { db, calls } = fakeDb(
      {
        csat_surveys: [{ data: { id: SURVEY }, error: null }],
        accounts: [{ data: { csat_question: 'How was your stay?' }, error: null }],
      },
      [{ conversation_id: 'conv1', account_id: 'acc1', contact_id: 'c1', closed_at: 't', agent_id: 'a1', team_id: null }],
    );
    const result = await sendDueCsatSurveys(db as never);
    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(mocks.sendInteractive).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acc1', userId: 'owner1', conversationId: 'conv1', contactId: 'c1' }),
    );
    const payload = (mocks.sendInteractive.mock.calls[0] as unknown as [{ payload: { body: string } }])[0].payload;
    expect(payload.body).toBe('How was your stay?');
    const updates = calls.filter((c) => c.table === 'csat_surveys' && c.op === 'update');
    expect(updates.at(-1)?.args[0]).toMatchObject({ status: 'sent' });
  });

  it('skips a chat another pass already claimed', async () => {
    const { db } = fakeDb(
      { csat_surveys: [{ data: null, error: { code: '23505' } }] },
      [{ conversation_id: 'conv1', account_id: 'acc1', contact_id: 'c1', closed_at: 't', agent_id: null, team_id: null }],
    );
    expect(await sendDueCsatSurveys(db as never)).toEqual({ sent: 0, failed: 0 });
    expect(mocks.sendInteractive).not.toHaveBeenCalled();
  });

  it('records a failed send', async () => {
    mocks.sendInteractive.mockRejectedValueOnce(new Error('outside window'));
    const { db, calls } = fakeDb(
      { csat_surveys: [{ data: { id: SURVEY }, error: null }], accounts: [{ data: {}, error: null }] },
      [{ conversation_id: 'conv1', account_id: 'acc1', contact_id: 'c1', closed_at: 't', agent_id: null, team_id: null }],
    );
    expect(await sendDueCsatSurveys(db as never)).toEqual({ sent: 0, failed: 1 });
    const update = calls.filter((c) => c.op === 'update').at(-1);
    expect(update?.args[0]).toMatchObject({ status: 'failed', error: 'outside window' });
  });
});

describe('recordCsatAnswer', () => {
  it('saves the score for this chat only and thanks the customer once', async () => {
    const reply = vi.fn(async () => undefined);
    const { db, calls } = fakeDb({
      csat_surveys: [{ data: { id: SURVEY }, error: null }],
      accounts: [{ data: { csat_thanks: 'Thanks!' }, error: null }],
    });
    const ok = await recordCsatAnswer({ db: db as never, accountId: 'acc1', conversationId: 'conv1', surveyId: SURVEY, score: 5, reply });
    expect(ok).toBe(true);
    expect(reply).toHaveBeenCalledWith('Thanks!');
    const filters = calls.filter((c) => c.table === 'csat_surveys' && c.op === 'eq').map((c) => c.args);
    expect(filters).toEqual(
      expect.arrayContaining([
        ['id', SURVEY],
        ['account_id', 'acc1'],
        ['conversation_id', 'conv1'],
      ]),
    );
  });

  it('does not thank twice for a repeat tap, and rejects a survey from another chat', async () => {
    const reply = vi.fn(async () => undefined);
    const repeat = fakeDb({ csat_surveys: [{ data: null, error: null }, { data: { id: SURVEY }, error: null }] });
    expect(
      await recordCsatAnswer({ db: repeat.db as never, accountId: 'acc1', conversationId: 'conv1', surveyId: SURVEY, score: 3, reply }),
    ).toBe(true);
    const foreign = fakeDb({ csat_surveys: [{ data: null, error: null }, { data: null, error: null }] });
    expect(
      await recordCsatAnswer({ db: foreign.db as never, accountId: 'acc1', conversationId: 'conv1', surveyId: SURVEY, score: 3, reply }),
    ).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });
});
