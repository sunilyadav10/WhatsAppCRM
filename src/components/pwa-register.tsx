"use client";

import { useEffect } from "react";
import { startPwa } from "@/hooks/use-install-app";

/** Registers the service worker and listens for the install offer. */
export function PwaRegister() {
  useEffect(() => {
    startPwa();
  }, []);
  return null;
}
