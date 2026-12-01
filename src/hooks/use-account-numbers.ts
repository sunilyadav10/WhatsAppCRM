"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export interface AccountNumber {
  id: string;
  label: string | null;
  display_phone: string | null;
  phone_number_id: string;
  is_primary: boolean;
}

/**
 * The account's WhatsApp numbers (no tokens), main number first. The
 * inbox uses it to say which number a chat runs on, only when there is
 * more than one.
 */
export function useAccountNumbers() {
  const { accountId } = useAuth();
  const [numbers, setNumbers] = useState<AccountNumber[]>([]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("whatsapp_config")
      .select("id, label, display_phone, phone_number_id, is_primary")
      .eq("account_id", accountId)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        setNumbers(error ? [] : ((data ?? []) as AccountNumber[]));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return numbers;
}

/** "Front desk", else the readable number, else the Meta id. */
export function numberName(n: AccountNumber): string {
  return n.label || n.display_phone || n.phone_number_id;
}
