"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageSquarePlus, Phone, Search, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import { parseInternationalPhone } from "@/lib/whatsapp/phone-utils";
import { cn } from "@/lib/utils";
import type { Contact } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Found = Pick<Contact, "id" | "name" | "phone" | "wa_username">;

interface NewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the conversation to open once it exists. */
  onStarted: (conversationId: string) => void;
}

const SEARCH_LIMIT = 8;

/** Escape the characters PostgREST's or() filter treats as syntax. */
function safeTerm(s: string): string {
  return s.replace(/[,()*%\\]/g, " ").trim();
}

/**
 * Start a chat from the inbox: pick an existing contact, or type a new
 * number. The chat opens right away; the composer offers a template
 * when WhatsApp's 24-hour window is closed.
 */
export function NewChatDialog({ open, onOpenChange, onStarted }: NewChatDialogProps) {
  const t = useTranslations("Inbox.newChat");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [name, setName] = useState("");
  const [starting, setStarting] = useState(false);
  const seq = useRef(0);

  const term = safeTerm(query);
  const phoneCandidate = parseInternationalPhone(query.trim());
  const looksLikePhone = /^\+?[\d\s().-]{6,}$/.test(query.trim());

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    if (term.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const digits = term.replace(/\D/g, "");
    const filters = [`name.ilike.%${term}%`, `wa_username.ilike.%${term}%`];
    if (digits.length >= 3) filters.push(`phone_normalized.ilike.%${digits}%`);
    const timer = setTimeout(() => {
      void createClient()
        .from("contacts")
        .select("id, name, phone, wa_username")
        .or(filters.join(","))
        .order("name")
        .limit(SEARCH_LIMIT)
        .then(({ data }) => {
          if (mine !== seq.current) return;
          setResults((data ?? []) as Found[]);
          setSearching(false);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [term, open]);

  function reset() {
    setQuery("");
    setResults([]);
    setName("");
    setStarting(false);
  }

  async function start(payload: { contact_id: string } | { phone: string; name?: string }) {
    setStarting(true);
    try {
      const res = await fetch("/api/conversations/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as
        | { conversation_id?: string; error?: string }
        | null;
      if (!res.ok || !body?.conversation_id) throw new Error(body?.error || t("failed"));
      onStarted(body.conversation_id);
      reset();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("failed"));
      setStarting(false);
    }
  }

  const exactMatch = phoneCandidate
    ? results.find((r) => r.phone?.replace(/\D/g, "") === phoneCandidate.replace(/\D/g, ""))
    : undefined;
  const showNewNumber = looksLikePhone && !exactMatch;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-popover-foreground">
            <MessageSquarePlus className="size-4 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="pl-9"
              aria-label={t("searchPlaceholder")}
            />
          </div>

          <ul className="max-h-64 space-y-1 overflow-y-auto" aria-live="polite">
            {searching && results.length === 0 && (
              <li className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t("searching")}
              </li>
            )}
            {results.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => void start({ contact_id: c.id })}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">
                      {c.name || contactHandle(c as Contact)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {contactHandle(c as Contact)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!searching && term.length >= 2 && results.length === 0 && !looksLikePhone && (
              <li className="px-2 py-2 text-xs text-muted-foreground">{t("noMatches")}</li>
            )}
          </ul>

          {showNewNumber && (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Phone className="h-4 w-4 text-muted-foreground" />
                {phoneCandidate ? t("newNumber", { phone: phoneCandidate }) : t("newNumberInvalid")}
              </p>
              {phoneCandidate && (
                <div className="grid gap-1.5">
                  <Label htmlFor="new-chat-name" className="text-xs text-muted-foreground">
                    {t("nameLabel")}
                  </Label>
                  <Input
                    id="new-chat-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("namePlaceholder")}
                    maxLength={120}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={starting}>
            {t("cancel")}
          </Button>
          {showNewNumber && (
            <Button
              onClick={() =>
                phoneCandidate &&
                void start({ phone: query.trim(), name: name.trim() || undefined })
              }
              disabled={!phoneCandidate || starting}
              className={cn(!phoneCandidate && "opacity-50")}
            >
              {starting ? <Loader2 className="size-4 animate-spin" /> : <MessageSquarePlus className="size-4" />}
              {t("startChat")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
