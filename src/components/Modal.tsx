"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

// Every sheet and full-screen view goes through the browser's own modal dialog.
// The top layer puts it above the tab bar and outside any transformed card,
// the page behind it can't be reached or scrolled, Escape closes it, and focus
// goes back to the button that opened it. Mount it only while it is open.
export function Modal({
  label,
  labelledBy,
  onClose,
  className,
  children,
}: {
  label?: string;
  labelledBy?: string;
  onClose: () => void;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  // Layout effect: its cleanup runs while the dialog is still in the page,
  // which close() needs in order to return focus.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    el.showModal();
    // Start on the element marked for it (usually the title), so opening a
    // sheet on a phone doesn't pop the keyboard.
    el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = overflow;
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Browsers may close on a repeated Escape without asking; keep state in step.
      onClose={() => {
        if (ref.current && !ref.current.open) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none justify-center border-0 text-slate-900 backdrop:bg-transparent dark:text-slate-100 ${className}`}
    >
      {children}
    </dialog>
  );
}
