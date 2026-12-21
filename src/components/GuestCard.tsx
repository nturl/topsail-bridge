"use client";

import { useEffect, useMemo, useState } from "react";
import { hourLabel } from "@/lib/heat";
import { track } from "@/lib/track";
import {
  DEFAULT_FORM,
  NAME_MAX,
  NOTE_MAX,
  clockLabel,
  dayAdvice,
  minutesLabel,
  noteForPrint,
  parseForm,
  spanLabel,
  summerSlower,
  type CardForm,
  type DayAdvice,
  type HourCell,
} from "@/lib/guest-card";

const LS_KEY = "bw.guestcard.v1";

const CARD =
  "rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(2,6,23,0.04),0_16px_40px_-24px_rgba(2,6,23,0.25)] dark:border-white/10 dark:bg-slate-900 dark:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]";
const LABEL = "text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400";
const FIELD =
  "mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-base text-slate-900 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100";
const FIELD_LABEL = "text-xs font-medium text-slate-600 dark:text-slate-400";

// Rendered with the page (not in globals.css) so @page and the hidden site
// chrome never touch printing from anywhere else on the site.
const PRINT_CSS = `
@page { size: letter portrait; margin: 0.5in; }
@media print {
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; padding: 0 !important; }
  body > footer, body > nav, .gc-screen { display: none !important; }
  main { max-width: none !important; padding: 0 !important; margin: 0 !important; }
  .gc-layout { display: block !important; }
  .gc-paper { border-radius: 0 !important; box-shadow: none !important; break-inside: avoid; }
}`;

export function GuestCard({
  out,
  back,
  dayNames,
  summer,
  basis,
  qr,
}: {
  out: HourCell[][]; // by day of week, Sunday first
  back: HourCell[][];
  dayNames: string[];
  summer: boolean; // the grids are summer readings only, not the whole year
  basis: string;
  qr: { path: string; size: number };
}) {
  const [form, setForm] = useState<CardForm>(DEFAULT_FORM);
  const [loaded, setLoaded] = useState(false);
  // Every half hour the measurements cover.
  const times = useMemo(() => out[0].flatMap((c) => [c.h * 60, c.h * 60 + 30]), [out]);

  useEffect(() => {
    try {
      setForm(parseForm(localStorage.getItem(LS_KEY), times));
    } catch {
      /* storage blocked: the form still works, it just isn't remembered */
    }
    setLoaded(true);
  }, [times]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(form));
    } catch {
      /* ignore */
    }
  }, [form, loaded]);

  const set = (patch: Partial<CardForm>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="gc-layout grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <style>{PRINT_CSS}</style>
      <form className={`gc-screen ${CARD} space-y-4`} onSubmit={(e) => e.preventDefault()}>
        <div>
          <label htmlFor="gc-name" className={FIELD_LABEL}>
            Property name (optional)
          </label>
          <input
            id="gc-name"
            value={form.name}
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder="Your Beach House"
            onChange={(e) => set({ name: e.target.value.slice(0, NAME_MAX) })}
            className={FIELD}
          />
        </div>
        <When
          legend="Check-out"
          id="gc-out"
          dayNames={dayNames}
          times={times}
          day={form.outDay}
          time={form.outTime}
          onDay={(outDay) => set({ outDay })}
          onTime={(outTime) => set({ outTime })}
        />
        <When
          legend="Check-in"
          id="gc-in"
          dayNames={dayNames}
          times={times}
          day={form.inDay}
          time={form.inTime}
          onDay={(inDay) => set({ inDay })}
          onTime={(inTime) => set({ inTime })}
        />
        <div>
          <label htmlFor="gc-note" className={FIELD_LABEL}>
            Note to guests (optional)
          </label>
          <textarea
            id="gc-note"
            value={form.note}
            maxLength={NOTE_MAX}
            rows={3}
            autoComplete="off"
            aria-describedby="gc-note-count"
            placeholder="Please start the dishwasher before you go."
            onChange={(e) => set({ note: e.target.value.slice(0, NOTE_MAX) })}
            className={FIELD}
          />
          <p id="gc-note-count" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {form.note.length} of {NOTE_MAX} characters
          </p>
        </div>
        <fieldset>
          <legend className={FIELD_LABEL}>Size</legend>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {(["full", "half"] as const).map((size) => (
              <label
                key={size}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm has-checked:border-sky-600 has-checked:bg-sky-50 dark:border-slate-700 dark:has-checked:border-sky-500 dark:has-checked:bg-sky-500/10"
              >
                <input
                  type="radio"
                  name="gc-size"
                  checked={form.size === size}
                  onChange={() => set({ size })}
                  className="accent-sky-600"
                />
                {size === "full" ? "Full page" : "Half page"}
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          onClick={() => {
            // No props: nothing the host chose or typed leaves the browser.
            track("guest_card_print");
            window.print();
          }}
          className="pressable min-h-11 w-full rounded-full bg-sky-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-sky-800"
        >
          Print the card
        </button>
        <button
          type="button"
          onClick={() => setForm(DEFAULT_FORM)}
          className="min-h-11 w-full rounded-full text-sm font-medium text-slate-600 hover:text-sky-700 dark:text-slate-300 dark:hover:text-sky-400"
        >
          Clear the form
        </button>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          What you enter is saved in this browser, and the card does not send it anywhere. The site counts page visits and
          taps on Print.
        </p>
      </form>

      <section aria-label="Card preview" className="min-w-0">
        <h2 className={`gc-screen mb-2 ${LABEL}`}>Preview</h2>
        <Paper form={form} out={out} back={back} dayNames={dayNames} summer={summer} basis={basis} qr={qr} />
      </section>
    </div>
  );
}

function When({
  legend,
  id,
  dayNames,
  times,
  day,
  time,
  onDay,
  onTime,
}: {
  legend: string;
  id: string;
  dayNames: string[];
  times: number[];
  day: number;
  time: number;
  onDay: (d: number) => void;
  onTime: (t: number) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label htmlFor={`${id}-day`} className={FIELD_LABEL}>
          {legend} day
        </label>
        <select id={`${id}-day`} value={day} onChange={(e) => onDay(Number(e.target.value))} className={FIELD}>
          {dayNames.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-time`} className={FIELD_LABEL}>
          {legend} time
        </label>
        <select id={`${id}-time`} value={time} onChange={(e) => onTime(Number(e.target.value))} className={FIELD}>
          {times.map((t) => (
            <option key={t} value={t}>
              {clockLabel(t)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function slowSentence(a: DayAdvice): string {
  return a.slowSpans.map(spanLabel).join(", and ");
}

// The card is paper: always white with dark ink, whatever the site theme.
// Everything that carries meaning is text, a border or an SVG shape, because
// browsers drop CSS backgrounds when printing.
function Paper({
  form,
  out,
  back,
  dayNames,
  summer,
  basis,
  qr,
}: {
  form: CardForm;
  out: HourCell[][];
  back: HourCell[][];
  dayNames: string[];
  summer: boolean; // the grids are summer readings only, not the whole year
  basis: string;
  qr: { path: string; size: number };
}) {
  const half = form.size === "half";
  const outHour = Math.floor(form.outTime / 60);
  const outDay = dayNames[form.outDay];
  const inDay = dayNames[form.inDay];
  const o = dayAdvice(out[form.outDay], outHour);
  const i = dayAdvice(back[form.inDay], Math.floor(form.inTime / 60));
  const outSummer = !summer && summerSlower("out", form.outDay);
  const inSummer = !summer && summerSlower("back", form.inDay);
  const note = noteForPrint(form.note);
  const name = form.name.trim();
  // Short names and notes leave room on a full page, so spend it on type that reads from
  // across the kitchen.
  const roomy = !half && note.length <= 120 && !note.includes("\n") && name.length <= 28;
  const BODY = half ? "text-xs leading-snug" : roomy ? "text-[15px] leading-snug @xl:text-lg @xl:leading-snug" : "text-[15px] leading-snug";

  return (
    <div className="@container">
      <article
        className={`gc-paper rounded-lg border-2 border-slate-900 bg-white text-slate-900 shadow-lg [overflow-wrap:anywhere] ${
          half ? "p-4 @xl:px-4 @xl:py-3" : "p-5 @xl:p-7"
        }`}
      >
        <div className="flex flex-col gap-4 @md:flex-row @md:items-start @md:justify-between">
          <div className="min-w-0 flex-1">
            {name && (
              <p className={`font-serif leading-tight tracking-tight ${half ? "mb-1 text-xl" : "mb-3 text-3xl"}`}>{name}</p>
            )}
            <h2 className={`font-serif leading-none tracking-tight ${half ? "text-2xl" : roomy ? "text-4xl @xl:text-5xl" : "text-4xl"}`}>
              Check-out: {outDay}, <span className="whitespace-nowrap">{clockLabel(form.outTime)}</span>
            </h2>
            <p className={`${half ? "mt-1.5" : "mt-3"} ${BODY}`}>
              {o.atHour == null ? (
                <>We don&apos;t have enough readings for that hour yet. Scan the code for the live number.</>
              ) : (
                <>
                  {summer ? "In summer, leaving" : "Leaving"} the island then usually takes{" "}
                  <strong
                    className={`whitespace-nowrap ${half ? "text-lg leading-none" : roomy ? "text-2xl @xl:text-4xl" : "text-2xl"}`}
                  >
                    about {o.atHour} min
                  </strong>, Surf City to
                  Hampstead over the bridge.
                </>
              )}
            </p>
            {outSummer && (
              <p className={`${half ? "mt-1.5" : "mt-3"} border-l-4 border-slate-900 pl-2.5 ${BODY}`}>
                <strong>Summer {outDay}s ran slower at the busy hours</strong> in our readings. Allow extra time and check the
                live number before you load the car.
              </p>
            )}
          </div>
          <div className="shrink-0 self-center text-center @md:self-start">
            <svg
              viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
              role="img"
              aria-label="QR code for topsailtraffic.com"
              shapeRendering="crispEdges"
              className={`mx-auto ${half ? "h-[1.2in] w-[1.2in]" : "h-[1.8in] w-[1.8in]"}`}
            >
              <rect x="-4" y="-4" width={qr.size + 8} height={qr.size + 8} fill="#fff" />
              <path d={qr.path} fill="#000" />
            </svg>
            <p className={half ? "text-[11px] leading-tight" : "text-xs"}>Scan for the live drive time</p>
            <p className="text-sm font-semibold">topsailtraffic.com</p>
          </div>
        </div>

        {o.flat && o.lo != null && o.hi != null && (
          <p className={`${half ? "mt-2" : "mt-5"} ${BODY}`}>
            <strong>{outSummer ? "Easy all day in our year-round numbers." : "Easy all day."}</strong>{" "}
            {summer ? "Summer " : ""}
            {outDay} crossings usually run {minutesLabel(o.lo, o.hi)} whenever you leave.
          </p>
        )}
        {o.slowRange && (
          <dl className={`grid gap-3 @md:grid-cols-2 ${half ? "mt-2" : "mt-5"} ${BODY}`}>
            <div>
              <dt className="font-semibold">Easiest near check-out</dt>
              <dd>
                {o.easier
                  ? `${spanLabel(o.easier)}, about ${minutesLabel(o.easier.lo, o.easier.hi)}`
                  : o.atHour == null
                    ? "Not enough readings to say"
                    : o.allSlowNearby
                      ? "The hours around check-out are all slow"
                      : "No hour nearby is much quicker than check-out"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Slowest hours</dt>
              <dd>
                {slowSentence(o)}, about {minutesLabel(o.slowRange.lo, o.slowRange.hi)}
              </dd>
            </div>
          </dl>
        )}

        <Strip cells={out[form.outDay]} advice={o} hour={outHour} day={summer ? `Summer ${outDay}s` : outDay} size={half ? "half" : roomy ? "roomy" : "full"} />

        <div className={`border-t border-slate-400 ${half ? "mt-1.5 pt-1.5" : "mt-5 pt-4"} ${BODY}`}>
          <p>
            <strong>
              Check-in: {inDay}, {clockLabel(form.inTime)}.
            </strong>{" "}
            {i.atHour == null
              ? "Not enough readings for that hour yet, so check the live number."
              : `${summer ? "In summer, heading" : "Heading"} to the island then usually takes about ${i.atHour} min.`}
            {i.flat && (inSummer ? " Easy all day in our year-round numbers." : " Easy all day.")}
            {i.easier && ` Easier nearby: ${spanLabel(i.easier)}.`}
            {i.slowRange && ` Slower: ${slowSentence(i)}.`}
            {inSummer && ` Summer ${inDay}s ran slower at the busy hours.`}
          </p>
        </div>

        {note && (
          <div className={`rounded-md border border-slate-900 ${half ? "mt-1.5 px-2.5 py-1" : "mt-5 px-4 py-3"} ${BODY}`}>
            <p className="font-semibold">From your host</p>
            <p className="whitespace-pre-line">{note}</p>
          </div>
        )}

        <p className={`text-slate-700 ${half ? "mt-1.5 text-[10px] leading-tight" : "mt-5 text-xs leading-relaxed"}`}>
          {basis} Each number is the median for that day and hour,{" "}
          {summer ? "summer only" : "summer and off-season mixed together"}, for the drive between Surf City and
          Hampstead. Add your drive to or from the bridge.
        </p>
      </article>
      {half && (
        <p className="mt-1.5 border-t border-dashed border-slate-500 pt-1 text-center text-[11px] text-slate-600 dark:text-slate-400 print:text-slate-700">
          Cut here
        </p>
      )}
    </div>
  );
}

// Minutes by hour as bars from zero. Slow hours are solid, the rest outlined,
// so it reads in black and white; the minutes are printed on every bar.
function Strip({
  cells,
  advice,
  hour,
  day,
  size,
}: {
  cells: HourCell[];
  advice: DayAdvice;
  hour: number;
  day: string;
  size: "half" | "full" | "roomy";
}) {
  const half = size === "half";
  const max = Math.max(1, ...cells.flatMap((c) => (c.min == null ? [] : [c.min])));
  const tall = half ? 28 : size === "roomy" ? 104 : 72;
  return (
    <figure className={half ? "mt-2" : "mt-5"}>
      <figcaption className={`font-semibold ${half ? "text-xs" : "text-[15px]"}`}>
        Leaving the island, hour by hour{" "}
        <span className="text-xs font-normal">
          ({day}, in minutes. {advice.slow.length > 0 ? "Solid bars are slower. " : ""}Boxed is check-out.)
        </span>
      </figcaption>
      <ol className={`flex items-end gap-px @md:gap-1 ${half ? "mt-1" : "mt-3"}`}>
        {cells.map((c) => {
          const height = c.min == null ? 0 : Math.round((c.min / max) * tall);
          const slow = advice.slow.includes(c.h);
          return (
            <li key={c.h} className="min-w-0 flex-1 text-center text-[11px] leading-tight">
              <span className="sr-only">
                {clockLabel(c.h * 60)}: {c.min == null ? "no reading" : `${c.min} minutes`}
                {slow ? ", slower" : ""}
                {c.h === hour ? ", your check-out hour" : ""}
              </span>
              <span aria-hidden>
                <span className="block font-semibold">{c.min ?? "?"}</span>
                <svg width="100%" height={height} className="block">
                  <rect
                    x="1"
                    y="1"
                    height={Math.max(0, height - 2)}
                    style={{ width: "calc(100% - 2px)" }}
                    fill={slow ? "#0f172a" : "#fff"}
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  />
                </svg>
                <span className={`mt-1 block whitespace-nowrap py-px text-[10px] @md:text-[11px] ${
                    c.h === hour ? "font-bold outline-2 -outline-offset-1 outline-slate-900 @md:-outline-offset-2" : ""
                  }`}>
                  {hourLabel(c.h)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
