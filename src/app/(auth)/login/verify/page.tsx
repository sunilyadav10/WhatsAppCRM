"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, ShieldCheck } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { cleanCode, safeNext } from "@/lib/auth/two-step";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Second step of sign-in for people who turned on two-step sign-in:
 * the six-digit code from their authenticator app. The proxy sends a
 * password-only session here and nowhere else.
 */
export default function VerifyPage() {
  return (
    <Suspense fallback={null}>
      <VerifyInner />
    </Suspense>
  );
}

function VerifyInner() {
  const t = useTranslations("TwoStep.verify");
  const next = safeNext(useSearchParams().get("next"));
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === "verified");
    if (listError || !factor) {
      setBusy(false);
      setError(t("noFactor"));
      return;
    }
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (verifyError) {
      setBusy(false);
      setCode("");
      setError(t("wrongCode"));
      return;
    }
    // Full navigation so the proxy sees the upgraded session cookie.
    window.location.href = next;
  }

  async function switchAccount() {
    await createClient().auth.signOut();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload so the cleared session reaches the proxy
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md border-border bg-card">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <ShieldCheck className="h-6 w-6 text-primary" aria-hidden />
          </div>
          <CardTitle className="text-xl text-foreground">{t("title")}</CardTitle>
          <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-4">
            {error && (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="two-step-code" className="text-muted-foreground">
                {t("codeLabel")}
              </Label>
              <Input
                id="two-step-code"
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                placeholder="123456"
                className="h-12 text-center font-mono text-2xl tracking-[0.4em]"
                aria-describedby="two-step-hint"
              />
              <p id="two-step-hint" className="text-xs text-muted-foreground">
                {t("hint")}
              </p>
            </div>
            <Button type="submit" disabled={code.length !== 6 || busy} className="w-full">
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t("submit")}
            </Button>
            <div className="flex flex-col items-center gap-1 text-center text-xs text-muted-foreground">
              <p>{t("lostPhone")}</p>
              <button type="button" onClick={() => void switchAccount()} className="text-primary hover:underline">
                {t("otherAccount")}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
