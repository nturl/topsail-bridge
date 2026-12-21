// A one-event .ics file and the matching Google Calendar link, built in the
// browser. Times are written as UTC instants, so no VTIMEZONE block is needed
// and every calendar shows the right local time on both sides of a DST change.

export type CalendarEvent = {
  uid: string;
  title: string;
  details: string;
  url: string;
  start: number;
  end: number;
  alarmMinutesBefore: number;
};

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

// RFC 5545 3.3.11. Control characters other than newline are not allowed in TEXT.
export function escapeText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\n/g, "\\n");
}

// RFC 5545 3.1: at most 75 octets per line, continuation lines start with a
// space, and a multi-byte character is never split.
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  let out = "";
  let used = 0;
  for (const ch of line) {
    const size = enc.encode(ch).length;
    if (used + size > 75) {
      out += "\r\n ";
      used = 1;
    }
    out += ch;
    used += size;
  }
  return out;
}

export function buildIcs(e: CalendarEvent, stampedAt: number): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Topsail Traffic//Arrive By//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${escapeText(e.uid)}`,
    `DTSTAMP:${utcStamp(stampedAt)}`,
    `DTSTART:${utcStamp(e.start)}`,
    `DTEND:${utcStamp(e.end)}`,
    `SUMMARY:${escapeText(e.title)}`,
    `DESCRIPTION:${escapeText(e.details)}`,
    `URL:${e.url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(e.title)}`,
    `TRIGGER:${e.alarmMinutesBefore > 0 ? "-" : ""}PT${e.alarmMinutesBefore}M`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(e: CalendarEvent): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${utcStamp(e.start)}/${utcStamp(e.end)}`,
    details: e.details,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
