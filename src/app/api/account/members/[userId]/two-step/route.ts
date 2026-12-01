import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { isAccountRole, roleRank } from "@/lib/auth/roles";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/account/members/:userId/two-step
 *
 * Turn off two-step sign-in for a teammate who lost their phone, so
 * they can sign in with their password and set it up again. Admins
 * only, never for someone with a higher role, never for yourself (use
 * Settings > Login & security). Logged in the activity log.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const ctx = await requireRole("admin");
    const { userId } = await params;
    if (!UUID.test(userId)) return NextResponse.json({ error: "Invalid member" }, { status: 400 });
    if (userId === ctx.userId) {
      return NextResponse.json({ error: "Change your own two-step sign-in in Login & security" }, { status: 400 });
    }

    const limit = checkRateLimit(`admin:twoStepReset:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const admin = supabaseAdmin();
    const { data: target, error } = await admin
      .from("profiles")
      .select("user_id, full_name, email, account_role")
      .eq("user_id", userId)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Could not load the member" }, { status: 500 });
    if (!target || !isAccountRole(target.account_role)) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (roleRank(target.account_role) > roleRank(ctx.role)) {
      return NextResponse.json({ error: "You cannot change this member" }, { status: 403 });
    }

    const { data: list, error: listError } = await admin.auth.admin.mfa.listFactors({ userId });
    if (listError) return NextResponse.json({ error: "Could not read two-step settings" }, { status: 500 });
    const factors = list?.factors ?? [];
    for (const factor of factors) {
      const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
      if (delError) return NextResponse.json({ error: "Could not turn off two-step sign-in" }, { status: 500 });
    }

    await admin.from("activity_log").insert({
      account_id: ctx.accountId,
      actor_id: ctx.userId,
      action: "member.two_step_reset",
      entity_type: "member",
      entity_id: userId,
      entity_label: (target.full_name || target.email || "").slice(0, 200),
    });

    return NextResponse.json({ ok: true, removed: factors.length });
  } catch (err) {
    return toErrorResponse(err);
  }
}
