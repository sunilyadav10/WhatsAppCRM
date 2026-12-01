"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { ClipboardList, ExternalLink, Loader2, RefreshCw, Send } from "lucide-react";

import { FORM_LIMITS, type PublishedForm } from "@/lib/whatsapp/forms-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Loaded = { forms: PublishedForm[] } | { error: string };

/**
 * Send a WhatsApp form (built and published in Meta's WhatsApp Manager)
 * into the open chat. The customer fills it in inside WhatsApp; the
 * answers come back into this chat.
 */
export function SendFormDialog({
  open,
  onOpenChange,
  conversationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: string;
}) {
  const t = useTranslations("Inbox.forms");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [picked, setPicked] = useState<PublishedForm | null>(null);
  const [body, setBody] = useState("");
  const [cta, setCta] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`/api/whatsapp/forms?conversation_id=${encodeURIComponent(conversationId)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { forms?: PublishedForm[]; error?: string };
        if (cancelled) return;
        setLoaded(res.ok ? { forms: data.forms ?? [] } : { error: data.error ?? t("loadFailed") });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ error: t("loadFailed") });
      });
    return () => {
      cancelled = true;
    };
  }, [open, reloadKey, t, conversationId]);

  function choose(form: PublishedForm) {
    setPicked(form);
    if (!body.trim()) setBody(t("defaultBody"));
    if (!cta.trim()) setCta(t("defaultCta"));
  }

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setPicked(null);
      setBody("");
      setCta("");
      setLoaded(null);
    }
  }

  async function send() {
    if (!picked || sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/whatsapp/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: conversationId,
          flow_id: picked.id,
          flow_name: picked.name,
          body,
          cta,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? t("sendFailed"));
        return;
      }
      toast.success(t("sent", { name: picked.name }));
      close(false);
    } catch {
      toast.error(t("sendFailed"));
    } finally {
      setSending(false);
    }
  }

  const bodyOk = body.trim().length > 0 && body.length <= FORM_LIMITS.bodyMax;
  const ctaOk = cta.trim().length > 0 && cta.length <= FORM_LIMITS.ctaMax;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="size-4 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!loaded ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("loading")}
            </div>
          ) : "error" in loaded ? (
            <div role="alert" className="space-y-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <p>{loaded.error}</p>
              <Button size="sm" variant="outline" onClick={() => { setLoaded(null); setReloadKey((k) => k + 1); }}>
                <RefreshCw className="size-3.5" />
                {t("retry")}
              </Button>
            </div>
          ) : loaded.forms.length === 0 ? (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              <p>{t("none")}</p>
              <a
                href="https://business.facebook.com/wa/manage/flows/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {t("openManager")}
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label>{t("pick")}</Label>
              <ul role="listbox" aria-label={t("pick")} className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {loaded.forms.map((form) => (
                  <li key={form.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={picked?.id === form.id}
                      onClick={() => choose(form)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60",
                        picked?.id === form.id && "bg-primary/10 text-foreground",
                      )}
                    >
                      <span className="truncate">{form.name}</span>
                      {form.categories[0] && (
                        <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">
                          {form.categories[0].replace(/_/g, " ").toLowerCase()}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {picked && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="form-body">{t("bodyLabel")}</Label>
                <Textarea
                  id="form-body"
                  rows={3}
                  value={body}
                  maxLength={FORM_LIMITS.bodyMax}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="form-cta">{t("ctaLabel")}</Label>
                <Input
                  id="form-cta"
                  value={cta}
                  maxLength={FORM_LIMITS.ctaMax}
                  onChange={(e) => setCta(e.target.value)}
                  className="max-w-xs"
                />
                <p className="text-xs text-muted-foreground">{t("ctaHint", { max: FORM_LIMITS.ctaMax })}</p>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={sending}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void send()} disabled={!picked || !bodyOk || !ctaOk || sending}>
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {t("send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
