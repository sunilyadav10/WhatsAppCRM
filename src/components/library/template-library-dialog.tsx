"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, Library, MessageSquareReply } from "lucide-react";

import { LIBRARY_MESSAGE_TEMPLATES, type LibraryMessageTemplate } from "@/lib/library/message-templates";
import { matchesFilter, usesFor, type LibraryFilter } from "@/lib/library/tags";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LibraryFilterBar, LibraryTagLine } from "./library-filter";

/** Fill {{n}} with its sample so the preview reads like a real message. */
function previewText(tpl: LibraryMessageTemplate): string {
  return tpl.body.replace(/\{\{(\d+)\}\}/g, (_, n) => tpl.samples[Number(n) - 1] ?? `{{${n}}}`);
}

/**
 * "Start from library": browse ready-made WhatsApp templates by industry
 * and use, then open one in the normal template form to adjust and
 * submit. Industry-specific items are listed before general ones.
 */
export function TemplateLibraryDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (template: LibraryMessageTemplate) => void;
}) {
  const t = useTranslations("Library");
  const [filter, setFilter] = useState<LibraryFilter>({ industry: "all", use: "all" });

  const uses = useMemo(() => usesFor(LIBRARY_MESSAGE_TEMPLATES, filter.industry), [filter.industry]);
  const items = useMemo(() => {
    const list = LIBRARY_MESSAGE_TEMPLATES.filter((tpl) => matchesFilter(tpl, filter));
    if (filter.industry === "all" || filter.industry === "general") return list;
    const own = list.filter((tpl) => tpl.industries.includes(filter.industry as never));
    return [...own, ...list.filter((tpl) => !own.includes(tpl))];
  }, [filter]);

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="bg-popover border-border sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-popover-foreground">
            <Library className="size-4 text-primary" />
            {t("templatesTitle")}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">{t("templatesDescription")}</DialogDescription>
        </DialogHeader>

        <LibraryFilterBar value={filter} uses={uses} onChange={setFilter} />

        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((tpl) => (
            <div key={tpl.name} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-foreground">{tpl.title}</p>
                <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                  {tpl.category === "Utility" ? t("utility") : t("marketing")}
                </span>
              </div>
              <LibraryTagLine industries={tpl.industries} uses={tpl.uses} />
              <p className="rounded-lg bg-muted/60 p-2 text-xs leading-relaxed text-foreground">{previewText(tpl)}</p>
              {tpl.buttons && tpl.buttons.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {tpl.buttons.map((b) => (
                    <span
                      key={b.text}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-primary"
                    >
                      <MessageSquareReply className="size-3" />
                      {b.text}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-auto flex justify-end pt-1">
                <Button size="sm" variant="outline" onClick={() => props.onPick(tpl)}>
                  {t("useTemplate")}
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
