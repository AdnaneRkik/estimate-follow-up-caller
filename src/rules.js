// The rules live here and not in the prompt. The voice agent reports what the customer said,
// this file decides what happens next.

export const MAX_ATTEMPTS = 3;
export const CALL_FROM = 9;   // customer's local time
export const CALL_UNTIL = 18;
export const MAX_DAYS_AHEAD = 30;

export const AGENT_OUTCOMES = ["go_ahead", "declined", "call_back", "office_question", "not_available", "wrong_number", "do_not_call"];

export function localClock(now, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekend: ["Sat", "Sun"].includes(p.weekday) };
}

const asDate = (d) => new Date(`${d}T12:00:00Z`);
const asText = (d) => d.toISOString().slice(0, 10);
const isWeekend = (d) => [0, 6].includes(asDate(d).getUTCDay());

export function addWorkdays(date, days) {
  const d = asDate(date);
  while (days > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (![0, 6].includes(d.getUTCDay())) days--;
  }
  return asText(d);
}

// Returns why this customer must not be called now, or null when it is fine to call.
export function whyNotNow(row, now) {
  const clock = localClock(now, row.time_zone);
  if (row.do_not_call) return "asked not to be called";
  if (row.status !== "open") return `estimate is ${row.status.replace("_", " ")}`;
  if (row.valid_until < clock.date) return "estimate has expired";
  if (row.next_call_on && row.next_call_on > clock.date) return `next call is on ${row.next_call_on}`;
  if (clock.weekend) return "weekend";
  if (clock.hour < CALL_FROM || clock.hour >= CALL_UNTIL) return "outside calling hours";
  return null;
}

// Checks what the agent sent. The message goes back to the agent, so it says what to do about it.
export function checkResult({ outcome, note, call_back_on }, today) {
  if (!AGENT_OUTCOMES.includes(outcome)) return `Unknown outcome. Use one of: ${AGENT_OUTCOMES.join(", ")}.`;
  if (outcome === "office_question" && !String(note || "").trim()) return "Write the customer's question in the note, then save again.";
  if (outcome === "call_back") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(call_back_on || "") || Number.isNaN(asDate(call_back_on).getTime()) || asText(asDate(call_back_on)) !== call_back_on)
      return "Ask the customer which day suits them, then save again with call_back_on as YYYY-MM-DD.";
    if (call_back_on <= today) return "That day is today or already past. Ask for another day, then save again.";
    if (asDate(call_back_on) - asDate(today) > MAX_DAYS_AHEAD * 864e5) return "That is more than 30 days away. Ask for an earlier day, or save it as office_question.";
    if (isWeekend(call_back_on)) return "The office does not call on weekends. Ask for a weekday, then save again.";
  }
  return null;
}

// What changes after a call. `attempts` already includes this call.
export function nextStep(outcome, { attempts, today, call_back_on, note }) {
  const quiet = { status: "open", next_call_on: addWorkdays(today, 2) };
  switch (outcome) {
    case "go_ahead": return { status: "accepted", next_call_on: null, task: ["Book the job", note] };
    case "declined": return { status: "declined", next_call_on: null };
    case "call_back": return { status: "open", next_call_on: call_back_on };
    case "office_question": return { status: "with_office", next_call_on: null, task: ["Call the customer back", note] };
    case "wrong_number": return { status: "with_office", next_call_on: null, task: ["Check the phone number", note] };
    case "do_not_call": return { status: "stopped", next_call_on: null, do_not_call: true };
    case "call_dropped": return { status: "with_office", next_call_on: null, task: ["Read the transcript", "The customer spoke, but the call ended before a result was saved."] };
    case "not_available":
    case "no_answer": return attempts >= MAX_ATTEMPTS ? { status: "no_reply", next_call_on: null } : quiet;
    default: throw new Error(`No rule for ${outcome}`);
  }
}

// What the agent may promise before hanging up. It comes from here, so it always matches what was saved.
const spokenDay = (d) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(asDate(d));
export function promise(outcome, call_back_on) {
  return {
    go_ahead: "The office will call you to set the day.",
    declined: "Thanks for letting us know, we will close the estimate.",
    call_back: call_back_on && `I'll call you on ${spokenDay(call_back_on)}.`,
    office_question: "Somebody from the office will call you back about that.",
    not_available: "We'll try again another day.",
    wrong_number: "Sorry about that, we'll correct our records.",
    do_not_call: "You won't get any more calls from us about this.",
  }[outcome];
}
