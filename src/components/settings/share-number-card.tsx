"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Check, Code2, Copy, Download, Link2, MessageCircle, QrCode } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  MAX_BUTTON_LABEL_LEN,
  MAX_PREFILL_LEN,
  chatButtonSnippet,
  waMeLink,
} from "@/lib/whatsapp/click-to-chat";
import type { PhoneHealth } from "@/lib/whatsapp/phone-health";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, text: string, okMessage: string, failMessage: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      toast.success(okMessage);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      toast.error(failMessage);
    }
  }
  return { copied, copy };
}

/**
 * Settings > WhatsApp: ways for customers to start a chat. A wa.me
 * link with an optional ready-made message, a QR code for print and
 * the front desk, and a floating chat button for a website.
 */
export function ShareNumberCard() {
  const t = useTranslations("Settings.share");
  const [phone, setPhone] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [prefill, setPrefill] = useState("");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#25D366");
  const [position, setPosition] = useState<"right" | "left">("right");
  const [qr, setQr] = useState<string | null>(null);
  const { copied, copy } = useCopy();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/whatsapp/health")
      .then((r) => (r.ok ? (r.json() as Promise<PhoneHealth>) : null))
      .then((h) => {
        if (cancelled) return;
        setPhone(h?.displayPhoneNumber ?? null);
        setLoaded(true);
      })
      .catch(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!label) setLabel(t("defaultLabel"));
    // Only seed once with the translated default.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const link = useMemo(() => waMeLink(phone, prefill), [phone, prefill]);
  const snippet = useMemo(
    () => (link ? chatButtonSnippet({ link, label, color, position }) : ""),
    [link, label, color, position],
  );

  useEffect(() => {
    if (!link) {
      setQr(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(link, { width: 480, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Link2 className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loaded && !link ? (
          <p className="text-sm text-muted-foreground">{t("notConnected")}</p>
        ) : (
          <>
            <div className="grid gap-2">
              <Label htmlFor="share-prefill" className="text-muted-foreground">
                {t("prefill")}
              </Label>
              <Textarea
                id="share-prefill"
                rows={2}
                maxLength={MAX_PREFILL_LEN}
                placeholder={t("prefillPlaceholder")}
                value={prefill}
                onChange={(e) => setPrefill(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t("prefillHint")}</p>
            </div>

            <div className="grid gap-2">
              <Label className="text-muted-foreground">{t("link")}</Label>
              <div className="flex gap-2">
                <Input readOnly value={link ?? ""} className="font-mono text-xs" aria-label={t("link")} />
                <Button
                  variant="outline"
                  disabled={!link}
                  onClick={() => link && void copy("link", link, t("copiedLink"), t("copyFailed"))}
                >
                  {copied === "link" ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {t("copy")}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-lg border border-border bg-white p-2">
                {qr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt={t("qrAlt")} className="h-full w-full" />
                ) : (
                  <QrCode className="h-10 w-10 text-muted-foreground" aria-hidden />
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">{t("qrTitle")}</p>
                <p className="text-xs text-muted-foreground">{t("qrHint")}</p>
                {qr && (
                  <a
                    href={qr}
                    download="stayline-whatsapp-qr.png"
                    className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
                  >
                    <Download className="size-4" />
                    {t("download")}
                  </a>
                )}
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-5">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Code2 className="size-4 text-primary" />
                {t("buttonTitle")}
              </p>
              <p className="text-xs text-muted-foreground">{t("buttonHint")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5 sm:col-span-1">
                  <Label htmlFor="share-label" className="text-xs text-muted-foreground">
                    {t("buttonLabel")}
                  </Label>
                  <Input
                    id="share-label"
                    value={label}
                    maxLength={MAX_BUTTON_LABEL_LEN}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="share-color" className="text-xs text-muted-foreground">
                    {t("buttonColor")}
                  </Label>
                  <Input
                    id="share-color"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-9 p-1"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="share-position" className="text-xs text-muted-foreground">
                    {t("buttonPosition")}
                  </Label>
                  <select
                    id="share-position"
                    value={position}
                    onChange={(e) => setPosition(e.target.value === "left" ? "left" : "right")}
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
                  >
                    <option value="right">{t("right")}</option>
                    <option value="left">{t("left")}</option>
                  </select>
                </div>
              </div>

              <div
                className="relative h-28 overflow-hidden rounded-lg border border-dashed border-border bg-muted/40"
                aria-label={t("preview")}
              >
                <span className="absolute left-3 top-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("preview")}
                </span>
                {link && (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute bottom-3 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-lg"
                    style={{
                      background: /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#25D366",
                      [position]: 12,
                    }}
                  >
                    <MessageCircle className="size-5" aria-hidden />
                    {label.trim() && <span>{label.trim()}</span>}
                  </a>
                )}
              </div>

              <Textarea readOnly rows={4} value={snippet} className="font-mono text-xs" aria-label={t("buttonTitle")} />
              <Button
                variant="outline"
                disabled={!snippet}
                onClick={() => void copy("snippet", snippet, t("copiedCode"), t("copyFailed"))}
              >
                {copied === "snippet" ? <Check className="size-4" /> : <Copy className="size-4" />}
                {t("copyCode")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
