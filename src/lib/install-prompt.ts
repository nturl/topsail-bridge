// Chrome and Edge fire beforeinstallprompt once per page load, on whichever page
// the visitor landed on. Holding it here, outside any component, keeps the
// one-tap install available after they move between pages. iOS never fires it.
export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let event: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

export function setInstallPrompt(e: InstallPromptEvent | null) {
  event = e;
  listeners.forEach((fn) => fn());
}

export const getInstallPrompt = () => event;

export function subscribeInstallPrompt(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    setInstallPrompt(e as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => setInstallPrompt(null));
}
