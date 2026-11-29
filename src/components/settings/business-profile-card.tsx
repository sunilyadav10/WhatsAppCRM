"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Building2, ImageUp, Loader2, RotateCcw, Store } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import {
  BUSINESS_PROFILE_LIMITS,
  BUSINESS_VERTICALS,
  type BusinessProfile,
} from "@/lib/whatsapp/business-profile-shared";
import {
  PROFILE_PHOTO_MAX_BYTES,
  PROFILE_PHOTO_TYPES,
  type ProfileFieldError,
} from "@/lib/whatsapp/business-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type LoadState =
  | { state: "loading" }
  | { state: "disconnected" }
  | { state: "unavailable"; error?: string }
  | { state: "connected"; profile: BusinessProfile };

interface Draft {
  about: string;
  description: string;
  address: string;
  email: string;
  website1: string;
  website2: string;
  vertical: string;
}

function toDraft(p: BusinessProfile): Draft {
  return {
    about: p.about,
    description: p.description,
    address: p.address,
    email: p.email,
    website1: p.websites[0] ?? "",
    website2: p.websites[1] ?? "",
    vertical: p.vertical,
  };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return (Object.keys(a) as (keyof Draft)[]).every((k) => a[k].trim() === b[k].trim());
}

/**
 * Settings > WhatsApp: the business profile customers see when they tap
 * the business name in WhatsApp. Edits go straight to Meta; a live
 * preview shows how the profile will read before saving.
 */
export function BusinessProfileCard() {
  const t = useTranslations("Settings.businessProfile");
  const { canEditSettings } = useAuth();
  const [load, setLoad] = useState<LoadState>({ state: "loading" });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fieldError, setFieldError] = useState<{ field: string; error: ProfileFieldError } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function applyProfile(profile: BusinessProfile) {
    setLoad({ state: "connected", profile });
    setDraft(toDraft(profile));
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/whatsapp/business-profile")
      .then((r) => (r.ok ? r.json() : { state: "unavailable" }))
      .then((body: LoadState) => {
        if (cancelled) return;
        if (body.state === "connected") applyProfile(body.profile);
        else setLoad(body);
      })
      .catch(() => !cancelled && setLoad({ state: "unavailable" }));
    return () => {
      cancelled = true;
    };
  }, []);

  const original = load.state === "connected" ? toDraft(load.profile) : null;
  const dirty = !!draft && !!original && !sameDraft(draft, original);
  const disabled = !canEditSettings || saving || uploading;

  function set<K extends keyof Draft>(key: K, value: string) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    if (fieldError && (fieldError.field === key || (fieldError.field === "websites" && key.startsWith("website")))) {
      setFieldError(null);
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setFieldError(null);
    try {
      const res = await fetch("/api/whatsapp/business-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          about: draft.about,
          description: draft.description,
          address: draft.address,
          email: draft.email,
          websites: [draft.website1, draft.website2],
          vertical: draft.vertical,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.profile) {
        applyProfile(body.profile);
        toast.success(t("saved"));
      } else if (res.status === 400 && body.field) {
        setFieldError({ field: body.field, error: body.error });
      } else {
        toast.error(body.message ? t("metaRefused", { message: body.message }) : t("saveFailed"));
      }
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(file: File) {
    if (!(PROFILE_PHOTO_TYPES as readonly string[]).includes(file.type)) {
      toast.error(t("errors.photoType"));
      return;
    }
    if (file.size > PROFILE_PHOTO_MAX_BYTES) {
      toast.error(t("errors.photoSize"));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/whatsapp/business-profile/photo", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.profile) {
        // Keep unsaved text edits; only refresh the photo.
        setLoad({ state: "connected", profile: body.profile });
        toast.success(t("photoSaved"));
      } else if (body.error === "appIdMissing") {
        toast.error(t("errors.appIdMissing"));
      } else if (body.message) {
        toast.error(t("metaRefused", { message: body.message }));
      } else {
        toast.error(t("photoFailed"));
      }
    } catch {
      toast.error(t("photoFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function errorFor(field: string): string | null {
    if (!fieldError || fieldError.field !== field) return null;
    return t(`errors.${fieldError.error}`);
  }

  const verticalLabel = (v: string) => (v ? t(`verticals.${v}`) : t("verticalNone"));

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Store className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {load.state === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("loading")}
          </p>
        )}
        {load.state === "disconnected" && (
          <p className="text-sm text-muted-foreground">{t("notConnected")}</p>
        )}
        {load.state === "unavailable" && (
          <p className="text-sm text-muted-foreground">{t("unavailable")}</p>
        )}

        {load.state === "connected" && draft && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
                  {load.profile.profilePictureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={load.profile.profilePictureUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <Building2 className="size-6 text-muted-foreground" />
                  )}
                </div>
                <div className="space-y-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    onClick={() => fileRef.current?.click()}
                  >
                    {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImageUp className="size-4" />}
                    {t("changePhoto")}
                  </Button>
                  <p className="text-xs text-muted-foreground">{t("photoHint")}</p>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={PROFILE_PHOTO_TYPES.join(",")}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void uploadPhoto(file);
                    }}
                  />
                </div>
              </div>

              <Field
                id="bp-about"
                label={t("about")}
                hint={t("aboutHint")}
                value={draft.about}
                max={BUSINESS_PROFILE_LIMITS.about}
                error={errorFor("about")}
                disabled={disabled}
                onChange={(v) => set("about", v)}
              />

              <div className="grid gap-2">
                <Label className="text-muted-foreground">{t("vertical")}</Label>
                <Select
                  value={draft.vertical}
                  onValueChange={(v) => set("vertical", (v as string) ?? "")}
                  disabled={disabled}
                >
                  <SelectTrigger className="w-full sm:w-72">
                    <SelectValue>{(v: string) => verticalLabel(v)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {BUSINESS_VERTICALS.map((v) => (
                      <SelectItem key={v} value={v}>
                        {t(`verticals.${v}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errorFor("vertical") && <p className="text-xs text-destructive">{errorFor("vertical")}</p>}
              </div>

              <Field
                id="bp-description"
                label={t("descriptionField")}
                value={draft.description}
                max={BUSINESS_PROFILE_LIMITS.description}
                error={errorFor("description")}
                disabled={disabled}
                multiline
                onChange={(v) => set("description", v)}
              />
              <Field
                id="bp-address"
                label={t("address")}
                value={draft.address}
                max={BUSINESS_PROFILE_LIMITS.address}
                error={errorFor("address")}
                disabled={disabled}
                onChange={(v) => set("address", v)}
              />
              <Field
                id="bp-email"
                label={t("email")}
                type="email"
                value={draft.email}
                max={BUSINESS_PROFILE_LIMITS.email}
                error={errorFor("email")}
                disabled={disabled}
                onChange={(v) => set("email", v)}
              />
              <div className="grid gap-2">
                <Label htmlFor="bp-web1" className="text-muted-foreground">
                  {t("websites")}
                </Label>
                <Input
                  id="bp-web1"
                  type="url"
                  placeholder="https://"
                  value={draft.website1}
                  maxLength={BUSINESS_PROFILE_LIMITS.website}
                  disabled={disabled}
                  onChange={(e) => set("website1", e.target.value)}
                />
                <Input
                  aria-label={t("secondWebsite")}
                  type="url"
                  placeholder="https://"
                  value={draft.website2}
                  maxLength={BUSINESS_PROFILE_LIMITS.website}
                  disabled={disabled}
                  onChange={(e) => set("website2", e.target.value)}
                />
                {errorFor("websites") && <p className="text-xs text-destructive">{errorFor("websites")}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button type="button" onClick={save} disabled={disabled || !dirty}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {t("save")}
                </Button>
                {dirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => {
                      if (original) setDraft(original);
                      setFieldError(null);
                    }}
                  >
                    <RotateCcw className="size-4" />
                    {t("discard")}
                  </Button>
                )}
                {!canEditSettings && <p className="text-xs text-muted-foreground">{t("adminOnlyHint")}</p>}
              </div>
            </div>

            <ProfilePreview
              photo={load.profile.profilePictureUrl}
              draft={draft}
              category={draft.vertical ? verticalLabel(draft.vertical) : ""}
              heading={t("previewTitle")}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field(props: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  max: number;
  error: string | null;
  disabled: boolean;
  multiline?: boolean;
  type?: string;
  onChange: (value: string) => void;
}) {
  const { id, label, hint, value, max, error, disabled, multiline, type, onChange } = props;
  const near = value.length > max * 0.9;
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className="text-muted-foreground">
          {label}
        </Label>
        <span className={`text-xs tabular-nums ${near ? "text-amber-600" : "text-muted-foreground"}`}>
          {value.length}/{max}
        </span>
      </div>
      {multiline ? (
        <Textarea
          id={id}
          rows={3}
          value={value}
          maxLength={max}
          disabled={disabled}
          aria-invalid={!!error}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          type={type}
          value={value}
          maxLength={max}
          disabled={disabled}
          aria-invalid={!!error}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** A phone-style preview of the profile as customers see it. */
function ProfilePreview(props: { photo: string | null; draft: Draft; category: string; heading: string }) {
  const { photo, draft, category, heading } = props;
  const sites = [draft.website1, draft.website2].map((s) => s.trim()).filter(Boolean);
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{heading}</p>
      <div className="space-y-3 rounded-2xl border bg-muted/40 p-4 text-sm">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-20 items-center justify-center overflow-hidden rounded-full border bg-background">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="size-full object-cover" />
            ) : (
              <Building2 className="size-7 text-muted-foreground" />
            )}
          </div>
          {category && <span className="text-xs text-muted-foreground">{category}</span>}
          {draft.about.trim() && <p className="text-foreground">{draft.about.trim()}</p>}
        </div>
        {draft.description.trim() && (
          <p className="whitespace-pre-wrap break-words text-muted-foreground">{draft.description.trim()}</p>
        )}
        {draft.address.trim() && <p className="break-words text-foreground">{draft.address.trim()}</p>}
        {draft.email.trim() && <p className="break-all text-primary">{draft.email.trim()}</p>}
        {sites.map((s) => (
          <p key={s} className="break-all text-primary">
            {s}
          </p>
        ))}
      </div>
    </div>
  );
}
