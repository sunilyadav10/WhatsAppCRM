"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { Team, TeamMember } from "@/types";

/**
 * The account's team queues and who sits in them. Teams are optional:
 * an account with none gets empty lists and the inbox hides every
 * team control.
 */
export function useTeams() {
  const { accountId, user } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    Promise.all([
      db.from("teams").select("*").eq("account_id", accountId).order("name"),
      db.from("team_members").select("team_id, user_id, account_id").eq("account_id", accountId),
    ]).then(([t, m]) => {
      if (cancelled) return;
      // A missing table (migration not applied yet) reads as "no teams".
      setTeams(t.error ? [] : ((t.data ?? []) as Team[]));
      setMembers(m.error ? [] : ((m.data ?? []) as TeamMember[]));
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const myTeamIds = useMemo(
    () => (user ? members.filter((m) => m.user_id === user.id).map((m) => m.team_id) : []),
    [members, user],
  );

  const teamsById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  return { teams, members, myTeamIds, teamsById, loaded, reload };
}
