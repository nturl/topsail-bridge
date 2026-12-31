"use client";

import { useEffect } from "react";
import "@/lib/install-prompt"; // listens for the install prompt on every page

// Names the worker's page cache; a new value per deploy makes every deploy
// install a fresh worker (see public/sw.js and next.config.ts).
const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || "1";

const register = (version: string) =>
  navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(version)}`, { updateViaCache: "none" });

// Home-screen apps can sit in the background for days without a navigation, so
// ask the server which build is live. registration.update() can't answer that:
// it refetches the old URL, whose bytes rarely change between deploys.
const UPDATE_CHECK_MS = 30 * 60 * 1000;

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;

    // Dev: a caching worker fights hot reload. Remove any left from a prod test.
    if (process.env.NODE_ENV !== "production") {
      sw.getRegistrations()
        .then((regs) => regs.forEach((r) => r.unregister()))
        .catch(() => {});
      return;
    }

    register(BUILD_ID).catch(() => {});

    const checkForDeploy = async () => {
      try {
        const r = await fetch("/version", { cache: "no-store" });
        const live = r.ok ? (await r.text()).trim() : "";
        if (/^[\w-]{1,64}$/.test(live) && live !== BUILD_ID) await register(live);
      } catch {
        /* offline: the next return checks again */
      }
    };

    // A new deploy's worker took over. This page may still reference chunks
    // the new deploy doesn't serve, so reload once, but never mid-glance: do it
    // when the app goes to the background, or the moment it comes back.
    // The first install also fires this; there is nothing stale to replace then.
    let hadController = Boolean(sw.controller);
    let reloadPending = false;
    let lastCheck = Date.now();
    // With no signal a reload can only lose what is on screen, so wait.
    const reload = () => {
      if (navigator.onLine) location.reload();
    };
    const onControllerChange = () => {
      if (!hadController) {
        // First claim of a page opened with no worker; later ones are deploys.
        hadController = true;
        return;
      }
      if (reloadPending) return;
      reloadPending = true;
      if (document.visibilityState === "hidden") reload();
    };
    const onVisibility = () => {
      if (reloadPending) {
        reload();
        return;
      }
      if (document.visibilityState === "visible" && Date.now() - lastCheck > UPDATE_CHECK_MS) {
        lastCheck = Date.now();
        void checkForDeploy();
      }
    };
    sw.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      sw.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return null;
}
