"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  EMBED_BORDER,
  EMBED_DIRS,
  EMBED_SIZES,
  EMBED_THEMES,
  EMBED_TITLE,
  LINK_SNIPPET,
  embedBox,
  embedPath,
  embedSnippet,
  type EmbedDir,
  type EmbedSize,
  type EmbedTheme,
} from "@/lib/embed";
import { track } from "@/lib/track";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400";

const DIR_LABEL: Record<EmbedDir, string> = { both: "Both ways", out: "Off the island", back: "To the island" };
const THEME_LABEL: Record<EmbedTheme, string> = { auto: "Match visitor", light: "Light", dark: "Dark" };
const SIZE_LABEL: Record<EmbedSize, string> = { compact: "Compact", standard: "Standard", wide: "Wide" };

export function WidgetBuilder() {
  const [dir, setDir] = useState<EmbedDir>("both");
  const [theme, setTheme] = useState<EmbedTheme>("auto");
  const [size, setSize] = useState<EmbedSize>("standard");
  const box = embedBox(size, dir);
  const src = embedPath({ dir, theme });

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <Choice legend="Direction" options={EMBED_DIRS} labels={DIR_LABEL} value={dir} onChange={setDir} />
        <Choice legend="Colors" options={EMBED_THEMES} labels={THEME_LABEL} value={theme} onChange={setTheme} />
        <Choice legend="Size" options={EMBED_SIZES} labels={SIZE_LABEL} value={size} onChange={setSize} />
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Up to {box.maxWidth}px wide and {box.height}px tall. It shrinks to fit narrower columns and phones.
        </p>
      </div>
      <div className={`min-w-0 ${size === "wide" ? "md:col-span-2" : ""}`}>
        <p className={LABEL}>Live preview</p>
        <iframe
          key={src}
          src={src}
          title={EMBED_TITLE}
          width="100%"
          height={box.height}
          className="mt-2 rounded-2xl"
          style={{ border: EMBED_BORDER, maxWidth: box.maxWidth }}
        />
      </div>
      <div className="min-w-0 md:col-span-2">
        <CopyBox
          label="Code for your page"
          code={embedSnippet({ dir, theme }, size)}
          rows={8}
          onCopy={() => track("widget_copy", { kind: "iframe", dir, theme, size })}
        />
      </div>
    </div>
  );
}

export function LinkSnippet() {
  return (
    <CopyBox label="Text link" code={LINK_SNIPPET} rows={3} onCopy={() => track("widget_copy", { kind: "link" })} />
  );
}

function Choice<T extends string>({
  legend,
  options,
  labels,
  value,
  onChange,
}: {
  legend: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className={LABEL}>{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o}
            className="pressable inline-flex min-h-11 cursor-pointer items-center rounded-full border border-slate-200 bg-white px-4 text-[13px] font-semibold text-slate-600 transition-colors hover:border-sky-300 has-checked:border-sky-700 has-checked:bg-sky-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sky-600 dark:border-white/15 dark:bg-slate-900 dark:text-slate-300 dark:has-checked:border-sky-700 dark:has-checked:bg-sky-700 dark:has-checked:text-white"
          >
            <input
              type="radio"
              name={name}
              value={o}
              checked={value === o}
              onChange={() => onChange(o)}
              className="sr-only"
            />
            {labels[o]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function CopyBox({ label, code, rows, onCopy }: { label: string; code: string; rows: number; onCopy: () => void }) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState("");

  useEffect(() => setStatus(""), [code]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("Copied.");
      onCopy();
    } catch {
      // No clipboard permission: leave it selected so a normal copy works.
      box.current?.focus();
      box.current?.select();
      setStatus("Selected. Copy it from here.");
    }
  }

  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <textarea
        ref={box}
        id={id}
        readOnly
        rows={rows}
        value={code}
        spellCheck={false}
        className="mt-2 block w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 p-3 font-mono text-base leading-relaxed wrap-anywhere text-slate-800 sm:text-[13px] dark:border-white/15 dark:bg-slate-950 dark:text-slate-200"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={copy}
          className="pressable inline-flex min-h-11 items-center rounded-full bg-sky-700 px-5 text-[13px] font-semibold text-white shadow-sm hover:bg-sky-800"
        >
          Copy
        </button>
        <span role="status" className="text-sm text-slate-600 dark:text-slate-300">
          {status}
        </span>
      </div>
    </div>
  );
}
