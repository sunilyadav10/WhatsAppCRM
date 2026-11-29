import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { dispatchConversationAssigned } from '@/lib/automations/engine';
import { getT } from '@/lib/i18n/translate';

const t = getT('Api');

/**
 * POST /api/conversations/:id/assign  { agent_id: string | null }
 *
 * Assigns (or unassigns) a conversation, then fires the
 * `conversation_assigned` automation trigger. The update runs as the
 * caller, so row-level security and the membership check in the
 * database still apply: an agent who has left the account comes back
 * as null.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireRole('agent');
    const { id: conversationId } = await params;
    const body = (await request.json().catch(() => null)) as { agent_id?: unknown } | null;
    const agentId = body?.agent_id;
    if (agentId !== null && (typeof agentId !== 'string' || !agentId)) {
      return NextResponse.json({ error: t('assign.invalidAgent') }, { status: 400 });
    }

    const { data: before } = await ctx.supabase
      .from('conversations')
      .select('assigned_agent_id')
      .eq('id', conversationId)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!before) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 });
    }

    const { data, error } = await ctx.supabase
      .from('conversations')
      .update({ assigned_agent_id: agentId })
      .eq('id', conversationId)
      .eq('account_id', ctx.accountId)
      .select('assigned_agent_id')
      .single();
    if (error) throw error;

    const assigned = (data as { assigned_agent_id: string | null }).assigned_agent_id ?? null;
    const previous = (before as { assigned_agent_id: string | null }).assigned_agent_id ?? null;
    if (assigned && assigned !== previous) {
      await dispatchConversationAssigned({
        accountId: ctx.accountId,
        conversationId,
        agentId: assigned,
      });
    }

    return NextResponse.json({ assigned_agent_id: assigned });
  } catch (err) {
    return toErrorResponse(err);
  }
}
