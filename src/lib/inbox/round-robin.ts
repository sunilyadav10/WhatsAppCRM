import { derivePresence, type StoredPresence } from "@/lib/presence";

/**
 * Pick who gets the next conversation for "assign round robin".
 *
 * Fair rotation without stored state: everyone who can reply is a
 * candidate, people who are online right now come first, and among
 * those the person with the fewest open conversations wins. After an
 * assignment that person's count goes up, so the next conversation
 * goes to someone else, which is the rotation people expect. Ties go
 * to whoever has waited longest since their last assignment, then to
 * a stable order so results are predictable.
 *
 * Viewers are never candidates (they cannot reply). When nobody is
 * online the same rule runs over everyone, so conversations are still
 * shared out instead of sitting unassigned.
 */

export interface AssigneeCandidate {
  userId: string;
  role: string;
  presence?: StoredPresence;
  lastSeenAt?: string | null;
  openConversations: number;
  /** ISO time of the most recent conversation assigned to them, if known. */
  lastAssignedAt?: string | null;
}

const CAN_REPLY = new Set(["owner", "admin", "agent"]);

export interface PickOptions {
  /** Only these user ids take part (auto-assignment pool). */
  pool?: readonly string[] | null;
  /** Return null instead of falling back to people who are away. */
  onlineOnly?: boolean;
}

export function pickRoundRobinAssignee(
  candidates: readonly AssigneeCandidate[],
  now: number = Date.now(),
  options: PickOptions = {},
): string | null {
  const inPool = options.pool && options.pool.length > 0 ? new Set(options.pool) : null;
  const eligible = candidates.filter(
    (c) => CAN_REPLY.has(c.role) && (!inPool || inPool.has(c.userId)),
  );
  if (eligible.length === 0) return null;

  const online = eligible.filter(
    (c) => derivePresence(c.presence, c.lastSeenAt, now) === "online",
  );
  if (options.onlineOnly && online.length === 0) return null;
  const pool = online.length > 0 ? online : eligible;

  const lastAssigned = (c: AssigneeCandidate) => {
    const t = c.lastAssignedAt ? Date.parse(c.lastAssignedAt) : NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };

  const sorted = [...pool].sort(
    (a, b) =>
      a.openConversations - b.openConversations ||
      lastAssigned(a) - lastAssigned(b) ||
      a.userId.localeCompare(b.userId),
  );
  return sorted[0].userId;
}
