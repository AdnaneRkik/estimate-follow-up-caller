import { checkResult, localClock, nextStep, promise, whyNotNow } from "./rules.js";

const digits = (x) => " ()-.+/".split("").reduce((s, c) => `replace(${s}, '${c}', '')`, x);
// The last ten digits, so "+1 303 555 0127" and "(303) 555-0127" are the same phone.
const SAME_PHONE = `substr(${digits("phone")}, -10) = substr(${digits("?1")}, -10)`;
const ROW = `SELECT e.*, c.first_name, c.last_name, c.phone, c.time_zone, c.do_not_call
             FROM estimates e JOIN customers c ON c.id = e.customer_id`;

export const findEstimate = (db, id) => db.prepare(`${ROW} WHERE e.id = ?`).bind(id).first();

export async function board(db, now) {
  const [e, c, t] = await db.batch([
    db.prepare(`${ROW} ORDER BY e.id`),
    db.prepare("SELECT * FROM calls ORDER BY created_at DESC, rowid DESC LIMIT 50"),
    db.prepare("SELECT * FROM office_tasks ORDER BY done, id DESC"),
  ]);
  return { estimates: e.results.map((r) => ({ ...r, not_now: whyNotNow(r, now) })), calls: c.results, tasks: t.results };
}

export async function saveResult(db, { call_id, estimate_id, saved_by, ...result }, now) {
  const row = await findEstimate(db, estimate_id);
  if (!row) return { ok: false, message: "This estimate does not exist." };
  const today = localClock(now, row.time_zone).date;
  if (saved_by === "agent") {
    const problem = checkResult(result, today);
    if (problem) return { ok: false, message: problem };
  }

  const before = await db.prepare("SELECT outcome, estimate_id FROM calls WHERE call_id = ?").bind(call_id).first();
  if (before && before.estimate_id !== estimate_id) return { ok: false, message: "This call belongs to another estimate." };
  // "Stop calling me" is final. Nothing said later in the call can undo it.
  if (before?.outcome === "do_not_call") return { ok: true, outcome: "do_not_call", message: "Already saved. This customer will not be called again.", tell_the_customer: promise("do_not_call") };

  const note = String(result.note || "").slice(0, 500);
  const attempts = row.attempts + (before ? 0 : 1);
  // "Go ahead, and please no more automated calls": the calls stop, but the office still has to book the job.
  const earlier = before && result.outcome === "do_not_call" ? await db.prepare("SELECT what, detail FROM office_tasks WHERE call_id = ? AND done = 0").bind(call_id).first() : null;
  const step = nextStep(result.outcome, { attempts, today, call_back_on: result.call_back_on, note });
  const stillOurs = before || row.status === "open"; // a call cannot reopen an estimate somebody already closed

  const work = [
    db.prepare(`INSERT INTO calls (call_id, estimate_id, outcome, note, saved_by, created_at) VALUES (?1,?2,?3,?4,?5,?6)
                ON CONFLICT (call_id) DO UPDATE SET outcome = ?3, note = ?4, saved_by = ?5`)
      .bind(call_id, estimate_id, result.outcome, note, saved_by, now.toISOString()),
    db.prepare("DELETE FROM office_tasks WHERE call_id = ? AND done = 0").bind(call_id),
  ];
  if (stillOurs) work.push(db.prepare("UPDATE estimates SET status = ?, attempts = ?, next_call_on = ? WHERE id = ?")
    .bind(step.status, attempts, step.next_call_on, estimate_id));
  if (earlier) step.task = [earlier.what, `${earlier.detail} The customer also asked for no more automated calls.`.trim()];
  if (step.task) work.push(db.prepare("INSERT OR IGNORE INTO office_tasks (estimate_id, call_id, what, detail, created_at) VALUES (?,?,?,?,?)")
    .bind(estimate_id, call_id, step.task[0], step.task[1] || "", now.toISOString()));
  if (step.do_not_call) {
    // By phone number, not by customer: the same person can be in the list twice, and the number can be written in another way: (303) 555-0127.
    work.push(db.prepare(`UPDATE customers SET do_not_call = 1 WHERE ${SAME_PHONE}`).bind(row.phone));
    work.push(db.prepare(`UPDATE estimates SET status = 'stopped', next_call_on = NULL WHERE customer_id IN (SELECT id FROM customers WHERE ${SAME_PHONE}) AND status = 'open'`).bind(row.phone));
  }
  await db.batch(work);
  return { ok: true, outcome: result.outcome, message: "Saved.", tell_the_customer: before?.outcome === result.outcome && result.outcome !== "call_back" ? "Got it, I've added that for the office." : promise(result.outcome, step.next_call_on) };
}

// Runs when a call has ended. If the agent saved nothing, the call still gets a result.
export async function callEnded(db, call, now) {
  const saved = await db.prepare("SELECT estimate_id FROM calls WHERE call_id = ?").bind(call.call_id).first();
  // A test call from the Retell dashboard arrives without variables, so the saved result is asked first.
  const estimate_id = saved?.estimate_id ?? call.retell_llm_dynamic_variables?.estimate_id;
  if (!estimate_id || !(await findEstimate(db, estimate_id))) return { ignored: true };
  if (!saved) {
    const customerSpoke = /^User:\s*\S/m.test(call.transcript || "");
    const outcome = call.disconnection_reason === "user_requested_dnc" ? "do_not_call" : customerSpoke && call.disconnection_reason !== "voicemail_reached" ? "call_dropped" : "no_answer";
    await saveResult(db, { call_id: call.call_id, estimate_id, saved_by: "safety_net", outcome, note: "" }, now);
  }
  const seconds = Math.round((call.duration_ms ?? (call.end_timestamp - call.start_timestamp)) / 1000) || 0;
  await db.prepare("UPDATE calls SET ended_because = ?, seconds = ?, transcript = ? WHERE call_id = ?")
    .bind(call.disconnection_reason || "", seconds, call.transcript || "", call.call_id).run();
  return { ignored: false };
}
