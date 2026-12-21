"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/Modal";
import { sharePage } from "@/lib/share";

// Chrome/Edge on Android (and desktop) fire this; iOS Safari never does.
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// Where the visitor is, which decides the steps we can honestly show.
// - ios-safari: Share > Add to Home Screen (Apple's iPhone User Guide, iOS 26/27).
// - ios-other: Chrome, Firefox, Edge on iOS. Since iOS 16.4 third-party browsers
//   *can* offer Add to Home Screen in their Share menu (WebKit, Safari 16.4
//   notes), so point there, with Safari as the fallback.
// - in-app: Facebook, Instagram, TikTok and similar webviews have no way to
//   install, so the only useful step is getting out to a real browser.
type Platform = "ios-safari" | "ios-other" | "android" | "in-app" | "desktop";

const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|Snapchat|musical_ly|BytedanceWebview|TikTok|LinkedInApp|Pinterest|Line\/|GSA\/|; wv\)/;
const IOS_OTHER = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/;

function detect(): { platform: Platform; ios: boolean } {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac; touch support gives it away.
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (IN_APP.test(ua)) return { platform: "in-app", ios };
  if (ios) return { platform: IOS_OTHER.test(ua) ? "ios-other" : "ios-safari", ios };
  if (/Android/.test(ua)) return { platform: "android", ios };
  return { platform: "desktop", ios };
}

function ShareIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v12" />
      <path d="m8 7 4-4 4 4" />
      <path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8" />
    </svg>
  );
}

// Safari 26's Page Menu button: three lines, the last one short.
function PageMenuIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <path d="M4 6.5h16M4 12h16M4 17.5h9" />
    </svg>
  );
}

function AddSquareIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}

const INLINE_ICON = "mx-0.5 inline-block -translate-y-px align-middle text-sky-700 dark:text-sky-400";

/* Depersonalized mockups of the three iOS moments, drawn in the app's own style. */

function BrowserBarMock() {
  return (
    <div aria-hidden className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-4 dark:border-slate-700 dark:bg-slate-800">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-sky-100 text-sky-700 ring-2 ring-sky-500 dark:bg-sky-500/15 dark:text-sky-400">
        <PageMenuIcon />
      </span>
      <span className="flex-1 text-center text-xs text-slate-500 dark:text-slate-400">topsailtraffic.com</span>
    </div>
  );
}

function ShareMenuMock() {
  return (
    <div aria-hidden className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
      <div className="space-y-2.5 px-4 py-3 opacity-35">
        <div className="h-2.5 w-32 rounded-full bg-slate-300 dark:bg-slate-600" />
        <div className="h-2.5 w-24 rounded-full bg-slate-300 dark:bg-slate-600" />
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 bg-sky-50 px-4 py-2.5 dark:border-slate-700 dark:bg-sky-500/10">
        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Add to Home Screen</span>
        <span className="text-sky-700 dark:text-sky-400">
          <AddSquareIcon />
        </span>
      </div>
    </div>
  );
}

function AddDialogMock() {
  return (
    <div aria-hidden className="rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-center justify-between px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px]"
            style={{ background: "linear-gradient(155deg,#7dd3fc,#0369a1)" }}
          >
            <span className="flex h-[22px] w-[34px] items-center justify-center rounded-[50%] border-2 border-slate-900 bg-white text-[10px] font-extrabold text-slate-900">
              TI
            </span>
          </span>
          <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Topsail Traffic</span>
        </div>
        <span className="rounded-full bg-sky-600 px-3.5 py-1 text-xs font-semibold text-white">Add</span>
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 dark:border-slate-700">
        <span className="text-[13px] text-slate-600 dark:text-slate-300">Open as Web App</span>
        <span className="flex h-5 w-8 items-center justify-end rounded-full bg-emerald-500 p-0.5" aria-hidden>
          <span className="h-4 w-4 rounded-full bg-white shadow" />
        </span>
      </div>
    </div>
  );
}

function StepCaption({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <p className="mb-1.5 text-[13px] font-medium text-slate-600 dark:text-slate-300">
      <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-700 text-[11px] font-bold text-white">
        {n}
      </span>
      {children}
    </p>
  );
}

function TextSteps({ steps }: { steps: React.ReactNode[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={i}>
          <StepCaption n={i + 1}>{s}</StepCaption>
        </li>
      ))}
    </ol>
  );
}

const BODY = "text-sm leading-snug text-slate-700 dark:text-slate-200";
const PRIMARY_BTN = "pressable min-h-11 w-full rounded-xl bg-sky-700 py-2.5 text-sm font-medium text-white hover:bg-sky-800";

export function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [platform, setPlatform] = useState<Platform>("desktop");
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [shareLabel, setShareLabel] = useState("Share it with a friend");
  const [copyLabel, setCopyLabel] = useState("Copy link");

  useEffect(() => {
    const d = detect();
    setPlatform(d.platform);
    setIos(d.ios);
    setInstalled(
      window.matchMedia?.("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!open) return null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyLabel("Copied. Paste it in your browser");
    } catch {
      setCopyLabel("Press and hold the address above");
    }
    setTimeout(() => setCopyLabel("Copy link"), 3000);
  }

  let body: React.ReactNode;
  if (installed) {
    body = (
      <p className={BODY}>
        You already have it. Topsail Traffic is on your home screen and opens full-screen like an app.
      </p>
    );
  } else if (installEvent) {
    body = (
      <div className="space-y-3">
        <p className={BODY}>One tap puts Topsail Traffic on your home screen.</p>
        <button
          onClick={async () => {
            await installEvent.prompt();
            const { outcome } = await installEvent.userChoice;
            // The event is single-use. If they said no, the menu steps below
            // the button take over; if yes, appinstalled flips us to "installed".
            setInstallEvent(null);
            if (outcome === "accepted") onClose();
          }}
          className={PRIMARY_BTN}
        >
          Install Topsail Traffic
        </button>
      </div>
    );
  } else if (platform === "in-app") {
    const browser = ios ? "Safari" : "Chrome";
    body = (
      <div className="space-y-3">
        <p className={BODY}>
          This app&rsquo;s built-in browser can&rsquo;t add Topsail Traffic to your home screen. Open it in {browser}{" "}
          first:
        </p>
        <TextSteps
          steps={[
            <>
              Tap the <span className="font-semibold">&middot;&middot;&middot;</span> or
              <span className={INLINE_ICON}>
                <ShareIcon size={14} />
                <span className="sr-only">Share</span>
              </span>
              menu in this app
            </>,
            <>
              Choose <span className="font-semibold">Open in browser</span> (or Open in {browser})
            </>,
            <>
              Tap <span className="font-semibold">Get the app</span> again there
            </>,
          ]}
        />
        <p className="select-all rounded-xl bg-slate-100 py-2.5 text-center text-sm font-medium dark:bg-slate-800">
          topsailtraffic.com
        </p>
        <button onClick={copyLink} className={PRIMARY_BTN}>
          {copyLabel}
        </button>
      </div>
    );
  } else if (platform === "ios-safari") {
    body = (
      <ol className="space-y-4">
        <li>
          <StepCaption n={1}>
            Tap
            <span className={INLINE_ICON}>
              <PageMenuIcon size={15} />
              <span className="sr-only">the page menu button</span>
            </span>
            by the address, then <span className="font-semibold">Share</span>
          </StepCaption>
          <BrowserBarMock />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            See a
            <span className={INLINE_ICON}>
              <ShareIcon size={13} />
              <span className="sr-only">Share</span>
            </span>
            button instead? Tap that.
          </p>
        </li>
        <li>
          <StepCaption n={2}>
            Scroll down, tap <span className="font-semibold">Add to Home Screen</span>
          </StepCaption>
          <ShareMenuMock />
        </li>
        <li>
          <StepCaption n={3}>
            Leave <span className="font-semibold">Open as Web App</span> on, tap{" "}
            <span className="font-semibold">Add</span>
          </StepCaption>
          <AddDialogMock />
        </li>
      </ol>
    );
  } else if (platform === "ios-other") {
    body = (
      <div className="space-y-3">
        <TextSteps
          steps={[
            <>
              Tap <span className="font-semibold">Share</span>{" "}in your browser&rsquo;s toolbar or menu
            </>,
            <>
              Tap <span className="font-semibold">Add to Home Screen</span>, then <span className="font-semibold">Add</span>
            </>,
          ]}
        />
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Not in the list? Open this page in Safari and tap Get the app there.
        </p>
      </div>
    );
  } else if (platform === "android") {
    body = (
      <TextSteps
        steps={[
          <>
            Open your browser menu (<span className="font-semibold">&#8942;</span> in Chrome)
          </>,
          <>
            Tap <span className="font-semibold">Add to home screen</span> or{" "}
            <span className="font-semibold">Install app</span>
          </>,
          <>
            Tap <span className="font-semibold">Install</span>
          </>,
        ]}
      />
    );
  } else {
    body = (
      <p className={BODY}>
        It&rsquo;s made for your phone. Open <span className="font-semibold">topsailtraffic.com</span> in Safari on
        iPhone or Chrome on Android, then tap <span className="font-semibold">Get the app</span>.
      </p>
    );
  }

  return (
    <Modal
      labelledBy="install-title"
      onClose={onClose}
      className="items-end bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        className="animate-sheet-up max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl dark:bg-slate-900 sm:rounded-3xl"
        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom, 0px))" }}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 id="install-title" tabIndex={-1} data-autofocus className="font-serif text-2xl outline-none">
            Get the app
          </h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
            ✕
          </button>
        </div>
        {!installed && (
          <p className="mb-4 text-[13px] leading-snug text-slate-500 dark:text-slate-400">
            Opens full-screen, straight to your drive time, and still opens on a weak signal. Free, no app store.
          </p>
        )}

        {body}

        <button
          onClick={async () => {
            const result = await sharePage();
            if (result === "shared") return;
            setShareLabel(result === "copied" ? "Link copied" : "Send them to topsailtraffic.com");
            setTimeout(() => setShareLabel("Share it with a friend"), result === "copied" ? 2000 : 8000);
          }}
          className="pressable mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:border-sky-300 dark:border-slate-700 dark:text-slate-200 dark:hover:border-sky-700"
        >
          <ShareIcon />
          {shareLabel}
        </button>
      </div>
    </Modal>
  );
}
