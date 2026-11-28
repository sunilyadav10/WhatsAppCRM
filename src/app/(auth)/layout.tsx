import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { BrandLockup } from "@/components/layout/brand-mark";

// Shared metadata for auth pages (login / signup / forgot-password).
// None of these should be indexed — they'd compete with the marketing
// landing in SERPs and offer nothing to a searcher who hasn't already
// signed up. Each page still gets its own <title> via its own
// metadata.title override below the route group layout.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

// Sign-in screens get a brand panel on wide screens: the laurel,
// the product name and one plain line about what it does. The form
// pages render unchanged on the right; on phones the panel is hidden
// and the form fills the screen as before.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="brand-canvas min-h-screen lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        aria-hidden
        className="relative hidden overflow-hidden bg-sidebar text-sidebar-foreground lg:flex lg:flex-col lg:justify-between lg:p-12"
      >
        {/* Out-of-focus laurel light, echoing the logo gradient. */}
        <div className="pointer-events-none absolute -right-32 -top-32 size-[28rem] rounded-full bg-[image:var(--brand-gradient)] opacity-25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 size-[22rem] rounded-full bg-sidebar-primary opacity-10 blur-3xl" />

        <BrandLockup size="lg" className="relative" />

        <div className="relative max-w-md">
          <p className="brand-wordmark text-4xl leading-tight text-balance">
            {BRAND.tagline}
          </p>
          <div className="mt-8 h-px w-16 bg-[image:var(--brand-gradient)]" />
        </div>

        <p className="relative text-xs text-sidebar-muted">
          {BRAND.ownerFull}
        </p>
      </aside>
      <div className="min-w-0 [&>div]:bg-transparent">{children}</div>
    </div>
  );
}
