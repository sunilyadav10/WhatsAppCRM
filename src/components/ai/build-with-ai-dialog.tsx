"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BUILD_MAX_DESCRIPTION, type BuildKind } from "@/lib/ai/build-draft";

/** sessionStorage key the new-automation page reads the draft from. */
export const AI_AUTOMATION_DRAFT_KEY = "stayline.aiAutomationDraft";

/**
 * "Build with AI": the person describes what they want, the AI drafts
 * it, and the draft opens in the normal editor for review. Automations
 * open unsaved; flows are created as inactive drafts. Nothing goes live
 * until the person switches it on.
 */
export function BuildWithAiDialog({
  kind,
  open,
  onOpenChange,
}: {
  kind: BuildKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("BuildWithAi");
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const examples = [t(`${kind}.example1`), t(`${kind}.example2`), t(`${kind}.example3`)];

  async function build() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/ai/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, description }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        draft?: unknown;
        flow?: { id: string };
        issues?: unknown[];
      };
      if (!res.ok) {
        toast.error(json.error ?? t("failed"));
        return;
      }
      const issueCount = Array.isArray(json.issues) ? json.issues.length : 0;
      if (kind === "automation" && json.draft) {
        try {
          sessionStorage.setItem(AI_AUTOMATION_DRAFT_KEY, JSON.stringify(json.draft));
        } catch {
          toast.error(t("failed"));
          return;
        }
        toast.success(issueCount > 0 ? t("readyWithIssues", { count: issueCount }) : t("ready"));
        onOpenChange(false);
        router.push("/automations/new?draft=ai");
        return;
      }
      if (kind === "flow" && json.flow?.id) {
        toast.success(issueCount > 0 ? t("readyWithIssues", { count: issueCount }) : t("ready"));
        onOpenChange(false);
        router.push(`/flows/${json.flow.id}`);
        return;
      }
      toast.error(t("failed"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg bg-popover text-popover-foreground">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            {t(`${kind}.title`)}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {t(`${kind}.description`)}
          </DialogDescription>
        </DialogHeader>

        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value.slice(0, BUILD_MAX_DESCRIPTION))}
          placeholder={t(`${kind}.placeholder`)}
          className="min-h-32 bg-muted text-foreground"
          disabled={busy}
          autoFocus
        />

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t("tryOne")}</p>
          <div className="flex flex-wrap gap-1.5">
            {examples.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={busy}
                onClick={() => setDescription(ex)}
                className="rounded-full border border-border bg-muted px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">{t(`${kind}.reviewNote`)}</p>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("cancel")}
          </Button>
          <Button onClick={build} disabled={busy || description.trim().length < 10}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {busy ? t("building") : t("build")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
