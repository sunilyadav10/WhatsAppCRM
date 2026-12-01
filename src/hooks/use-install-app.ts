"use client";

import { useSyncExternalStore } from "react";

/**
 * "Install app" support. Browsers that can install the app (Chrome,
 * Edge, Android) fire `beforeinstallprompt`; we keep the event so a menu
 * item can offer the install later. Safari has no such event: people
 * use Share > Add to Home Screen there, so nothing is shown.
 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let listening = false;

function emit() {
  for (const l of listeners) l();
}

/** Start listening for the install offer and register the service worker. */
export function startPwa(): void {
  if (typeof window === "undefined" || listening) return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
      console.warn("[pwa] service worker not registered:", err);
    });
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useInstallApp(): { canInstall: boolean; install: () => Promise<boolean> } {
  const canInstall = useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
  async function install() {
    const event = deferred;
    if (!event) return false;
    deferred = null;
    emit();
    await event.prompt();
    const choice = await event.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    return choice.outcome === "accepted";
  }
  return { canInstall, install };
}
