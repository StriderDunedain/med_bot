import links from "../gif_links.txt";
export const morningGifs = [
  ...new Set(
    links
      .split(/\s+/)
      .filter((link) =>
        /^https:\/\/(?:tenor\.com\/[a-zA-Z0-9]+|media\d*\.tenor\.com\/(?:m\/)?[\w-]+\/[\w.%-]+)\.gif$/.test(
          link,
        ),
      ),
  ),
];
const dayGifs = morningGifs;
import { greetings as dayTexts, gifs, nights } from "./messages.ts";
export type Med = {
  id: string;
  name: string;
  times: string[];
  days: string;
  start: string;
  end: string;
  mode: number;
  paused: boolean;
  activeFrom?: number;
};
type Event = {
  number?: number;
  id: string;
  med: string;
  when: string;
  name: string;
  status: string;
  next: number;
  created: number;
};
type User = {
  panel?: number;
  night?: Greeting;
  outgoing?: { token: string; text: string };

  reviewing?: boolean;
  selectedDays?: string;
  zone: string;
  quiet: boolean;
  morning: string;
  morningChanged?: number;
  pending?: {
    day: string;
    slot: string;
    lease: string;
    retryAt: number;
    attempts: number;
    text: string;
    letter: boolean;
  };
  letters: boolean;
  queue: { text: string; date: string }[];
  last: string;
  bag: number[];
  gifBag?: string[];
  meds: Med[];
  events: Event[];
  step: string;
  draft: Partial<Med>;
  seen: number[];
};
type Greeting = Pick<
  User,
  "morning" | "morningChanged" | "pending" | "queue" | "last" | "bag" | "gifBag"
>;
export function bedtime(u: User): Greeting {
  return (u.night ??= { morning: "", queue: [], last: "", bag: [] });
}
export const nightGifs = gifs;
export type State = Record<string, User>;
export type Out = {
  to: string;
  text: string;
  buttons: string[][];
  gif?: string;
  lease?: string;
  night?: boolean;
};
export const msg = (to: string, text: string, ...buttons: string[][]): Out => ({
  to,
  text,
  buttons,
});
export function user(): User {
  return {
    zone: "Europe/Vienna",
    quiet: true,
    morning: "",
    letters: false,
    queue: [],
    last: "",
    bag: [],
    meds: [],
    events: [],
    step: "",
    draft: {},
    seen: [],
  };
}
export function local(now: number, zone: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return [p.year + "-" + p.month + "-" + p.day, p.hour + ":" + p.minute];
}
export const plus = (date: string, n: number) =>
  new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10);
export const uid = () => crypto.randomUUID().slice(0, 18);
export const time = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const date = (s: string) =>
  /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  plus(s, 0) === s;
// Keep each medication tied to its own occurrence, even in a shared caption.
function reminder(to: string, u: User, events: Event[], follow = false) {
  const buttons: string[][] = [];
  const lines = [
    (follow ? "⏳ Нет отметки" : "🔔 Напоминание") + " · " + events[0].when,
  ];
  for (const e of events) {
    const prefix = e.number ? e.number + ". " : "";
    lines.push(prefix + (u.quiet ? "Личное напоминание" : "💊 " + e.name));
    const row: string[] = [];
    if (u.quiet) row.push(prefix + "👁 Название|reveal:" + e.id);
    if (e.status === "Без отметки")
      row.push(
        prefix + "✅ Принято|ok:" + e.id,
        prefix + "Пропустить|skip:" + e.id,
      );
    if (row.length) buttons.push(row);
    if (follow)
      buttons.push(
        ...[1, 2, 5].map((h) => [
          "Напомнить через " + h + " ч|later:" + e.id + ":" + h,
        ]),
        ["Своё время|custom:" + e.id],
      );
  }
  return msg(to, lines.join("\n"), ...buttons);
}
export function tick(state: State, allowed: string[], now: number) {
  const out: Out[] = [];
  for (const to of allowed) {
    const u = state[to];
    if (!u) continue;
    const [day] = local(now, u.zone);
    u.events = u.events.filter((e) => now - e.created < 30 * 86400000);
    // Only replay recent wall-clock minutes on the same local date.
    const recent = [0, 1, 2, 3, 4]
      .map((n) => now - n * 60000)
      .map((t) => ({ t, parts: local(t, u.zone) }))
      .filter((x) => x.parts[0] === day);
    const dow = String(new Date(day).getUTCDay() || 7);
    const groups = new Map<string, Event[]>();
    for (const m of u.meds) {
      if (m.paused || day < m.start || (m.end && day > m.end)) continue;
      for (const {
        t,
        parts: [, slot],
      } of recent) {
        if (
          t < (m.activeFrom ?? 0) - 60000 ||
          !m.days.includes(dow) ||
          !m.times.includes(slot)
        )
          continue;
        const when = day + " " + slot;
        if (!u.events.some((e) => e.med === m.id && e.when === when)) {
          const e = {
            id: uid(),
            med: m.id,
            name: m.name,
            when,
            status: m.mode ? "Без отметки" : "Без отслеживания",
            created: now,
            next: m.mode === 2 ? now + 600000 : 0,
          };
          u.events.push(e);
          const group = groups.get(when) ?? [];
          group.push(e);
          groups.set(when, group);
        }
      }
      for (const e of u.events) {
        if (e.med !== m.id || !e.next || now < e.next) continue;
        if (now - e.next < 300000) out.push(reminder(to, u, [e], true));
        e.next = 0;
      }
    }
    for (const group of groups.values()) {
      if (group.length > 1) group.forEach((event, i) => (event.number = i + 1));
      // Bound the GIF caption length even with long names.
      for (let i = 0; i < group.length; i += 8) {
        const note = reminder(to, u, group.slice(i, i + 8));
        note.gif = gifs[Math.floor(Math.random() * gifs.length)];
        out.push(note);
      }
    }
    const current = recent[0].parts[1];
    greet(u, u.letters, false, day, current, now, to, out);
    if (u.night) greet(u.night, u.letters, true, day, current, now, to, out);
  }
  return out;
}
function greet(
  u: Greeting,
  letters: boolean,
  night: boolean,
  day: string,
  current: string,
  now: number,
  to: string,
  out: Out[],
) {
  const greetings = night ? nights : dayTexts;
  const morningGifs = night ? nightGifs : dayGifs;
  const pending = u.pending;
  if (
    pending &&
    (pending.day !== day ||
      pending.slot !== u.morning ||
      (pending.letter &&
        (!letters ||
          !u.queue.some(
            (l) => "💌 Письмо от друга\n" + l.text === pending.text,
          ))))
  )
    delete u.pending;
  if (!u.morning || u.last === day) return;
  // Allow delayed cron runs, without sending yesterday's greeting.

  const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const late = minute(current) - minute(u.morning);
  if (
    !u.pending &&
    late >= 0 &&
    late < 30 &&
    now - late * 60000 + 59999 >= (u.morningChanged ?? 0)
  ) {
    const letter = letters ? u.queue.find((l) => l.date <= day) : undefined;
    let text: string;
    if (letter) text = "💌 Письмо от друга\n" + letter.text;
    else {
      if (!u.bag.length) u.bag = greetings.map((_, i) => i);
      const [index] = u.bag.splice(Math.floor(Math.random() * u.bag.length), 1);
      text = greetings[index] ?? greetings[0];
    }
    u.pending = {
      day,
      slot: u.morning,
      lease: "",
      retryAt: now,
      attempts: 0,
      text,
      letter: !!letter,
    };
  }
  const job = u.pending;
  if (job && late >= 0 && late < 45 && job.attempts < 3 && now >= job.retryAt) {
    job.lease = uid();
    job.retryAt = now + 120000;
    job.attempts++;
    const note = msg(to, job.text);
    note.lease = job.lease;
    note.night = night;
    out.push(note);
    // Retry as plain text if the animation request failed or timed out.
    if (job.attempts === 1 && morningGifs.length) {
      u.gifBag = u.gifBag?.filter((link) => morningGifs.includes(link)) ?? [];
      if (!u.gifBag.length) u.gifBag = [...morningGifs];
      out[out.length - 1].gif = u.gifBag.splice(
        Math.floor(Math.random() * u.gifBag.length),
        1,
      )[0];
    }
  }
}
export function acknowledge(state: State, note: Out) {
  const u = note.night ? state[note.to]?.night : state[note.to];
  if (!u) return;
  const job = u?.pending;
  if (!job || job.lease !== note.lease) return;
  if (job.letter) {
    const index = u.queue.findIndex(
      (l) => "💌 Письмо от друга\n" + l.text === job.text,
    );
    if (index >= 0) u.queue.splice(index, 1);
  }
  u.last = job.day;
  delete u.pending;
}
