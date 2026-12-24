export type OperatingWindow = { from: string; to: string };

export const fullDay: OperatingWindow = { from: "00:00", to: "00:00" };
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function readOperatingWindow(value: unknown): OperatingWindow | null {
  if (!value || typeof value !== "object" || !("from" in value) || !("to" in value)) return null;
  const { from, to } = value;
  return typeof from === "string" && time.test(from) && typeof to === "string" && time.test(to)
    ? { from, to } : null;
}

// The public schedule predates per-location settings. Only infer a daily
// interval when the text is unambiguous, otherwise leave all hours visible.
export function siteOperatingWindow(text: string | null | undefined): OperatingWindow {
  if (!text || /круглосуточно|24\s*\/\s*7/i.test(text)) return fullDay;
  const matches = Array.from(text.matchAll(/(?<![\d:])(\d{1,2})(?:[:.](\d{2}))?\s*(?:до|[-–—−])\s*(\d{1,2})(?:[:.](\d{2}))?(?![\d:])/gi));
  if (matches.length !== 1) return fullDay;
  const [, start, startMinutes = "00", end, endMinutes = "00"] = matches[0];
  const from = `${start.padStart(2, "0")}:${startMinutes}`;
  const to = `${end.padStart(2, "0")}:${endMinutes}`;
  return readOperatingWindow({ from, to: to === "24:00" ? "00:00" : to }) ?? fullDay;
}

function minutes(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(-2));
}

// Split a daily schedule at local hour boundaries. A night shift contributes
// to both sides of midnight, while each receipt retains its calendar date.
export function operatingSlots(window: OperatingWindow) {
  const from = minutes(window.from);
  const to = minutes(window.to);
  const slots: Array<{ hour: number; startMinute: number; endMinute: number }> = [];
  const stop = to > from ? to : to + 1440;
  for (let cursor = from; cursor < stop;) {
    const next = Math.min(stop, (Math.floor(cursor / 60) + 1) * 60);
    slots.push({ hour: Math.floor(cursor / 60) % 24, startMinute: cursor % 60, endMinute: next % 60 || 60 });
    cursor = next;
  }
  return slots;
}

export function operatingHours(window: OperatingWindow) {
  return [...new Set(operatingSlots(window).map(slot => slot.hour))];
}

// Put the largest gap between shifts at the edge of the chart.
export function combineHours(groups: number[][]): number[] {
  const hours = [...new Set(groups.flat())].sort((a, b) => a - b);
  if (!hours.length) return operatingHours(fullDay);
  let first = 0;
  let gap = hours[0] + 24 - hours[hours.length - 1];
  for (let i = 1; i < hours.length; i++) {
    if (hours[i] - hours[i - 1] > gap) {
      gap = hours[i] - hours[i - 1];
      first = i;
    }
  }
  return hours.slice(first).concat(hours.slice(0, first));
}

// End values above 24 mean "after midnight", so 22–02 is stored as [22,26).
export function hourEnds(hours: number[], from: number) {
  const start = hours.indexOf(from);
  if (start < 0) return [from + 1];
  const ends: number[] = [];
  for (const hour of hours.slice(start)) {
    // Do not include a closed gap when points have disjoint schedules.
    if (hour !== (from + ends.length) % 24) break;
    ends.push(from + ends.length + 1);
  }
  return ends;
}

export function withinHours(hour: number, from: number | null, to: number | null) {
  if (from === null || to === null) return true;
  return (hour < from ? hour + 24 : hour) < to;
}

export function formatHour(hour: number) {
  return `${String(hour === 24 ? 24 : hour % 24).padStart(2, "0")}:00`;
}

export function formatOperatingInterval(hour: number) {
  return `${formatHour(hour)}–${formatHour(hour + 1)}`;
}

export function formatHours(hours: number[]) {
  const spans: string[] = [];
  for (let i = 0; i < hours.length; i++) {
    const start = hours[i];
    while (i + 1 < hours.length && hours[i + 1] === (hours[i] + 1) % 24) i++;
    spans.push(`${formatHour(start)}–${formatHour(hours[i] + 1)}`);
  }
  return spans.join(", ");
}
