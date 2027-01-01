// Runs the real worker against a real local D1 database in a throwaway folder.
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import worker from "../src/index.js";
import { sign } from "../src/signature.js";
import { addWorkdays, whyNotNow } from "../src/rules.js";

const KEY = "test-key", PASSWORD = "office-test";
const dir = mkdtempSync(join(tmpdir(), "calls-"));
const { env: { DB }, dispose } = await getPlatformProxy({ persist: { path: dir } });
const sql = (f) => readFileSync(new URL(`../database/${f}`, import.meta.url), "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
const reset = async () => { await DB.batch([...sql("1_tables.sql"), ...sql("2_sample_data.sql")].map((s) => DB.prepare(s)));
  // The tests run on a Tuesday, the sample data counts from today. So "in 4 days" is set from the same Tuesday.
  await DB.prepare("UPDATE estimates SET next_call_on = ? WHERE id = 'EST-2052'").bind(inDays(4)).run();
};

// A Tuesday, 11:00 in Denver, close to today so the sample dates fit.
const start = new Date(); while (start.getUTCDay() !== 2) start.setUTCDate(start.getUTCDate() + 1);
start.setUTCHours(18, 0, 0, 0);
const env = { DB, RETELL_API_KEY: KEY, OFFICE_PASSWORD: PASSWORD, NOW: start.toISOString() };
const today = start.toISOString().slice(0, 10);
const inDays = (n) => { const d = new Date(start); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const post = async (path, data, { key = KEY, at = Date.now(), body = JSON.stringify(data) } = {}) => {
  const res = await worker.fetch(new Request(`https://x${path}`, { method: "POST", body, headers: { "X-Retell-Signature": `v=${at},d=${await sign(JSON.stringify(data), key, String(at))}` } }), env);
  return { status: res.status, body: await res.json() };
};
const lookup = (id, ok = true) => post("/tools/get_estimate", { name: "get_estimate", args: { estimate_id: id, right_person_confirmed: ok }, call: {} });
const save = (id, call_id, outcome, more = {}) => post("/tools/save_result", { args: { estimate_id: id, outcome, ...more }, call: { call_id: `call_${call_id}` } });
const ended = (id, call_id, more = {}) => post("/call-ended", { event: "call_ended", call: { call_id: `call_${call_id}`, retell_llm_dynamic_variables: { estimate_id: id }, transcript: "", disconnection_reason: "user_hangup", duration_ms: 42000, ...more } });
const est = (id) => DB.prepare("SELECT e.*, c.do_not_call, c.time_zone FROM estimates e JOIN customers c ON c.id=e.customer_id WHERE e.id=?").bind(id).first();
const tasks = async (id) => (await DB.prepare("SELECT * FROM office_tasks WHERE estimate_id=?").bind(id).all()).results;
const callRow = (id) => DB.prepare("SELECT * FROM calls WHERE call_id=?").bind(`call_${id}`).first();
const get = (path, pass) => worker.fetch(new Request(`https://x${path}`, { headers: pass ? { Authorization: "Basic " + btoa(`office:${pass}`) } : {} }), env);

let passed = 0, failed = 0;
const check = (ok, what, got) => { if (!ok) throw new Error(`${what}${got === undefined ? "" : `, got ${JSON.stringify(got)}`}`); };
const test = async (name, fn) => {
  await reset();
  try { await fn(); passed++; console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
};

await test("the right customer hears the estimate that was sent", async () => {
  const r = await lookup("EST-2041");
  check(r.status === 200 && r.body.total === "$6,840" && r.body.not_included === "any repairs to the ducts", "wrong estimate", r);
});
await test("nothing is shared before the person is confirmed", async () => {
  const r = await lookup("EST-2041", false);
  check(r.body.found === false && !JSON.stringify(r.body).includes("6,840"), "shared too early", r);
});
await test("a missing estimate tells the agent not to guess", async () => {
  const r = await lookup("EST-9999"); check(r.status === 200 && r.body.found === false && /Do not guess/.test(r.body.message), "no", r);
});
await test("a database failure gives the agent a sentence to use, not a crash", async () => {
  const log = console.error; console.error = () => {};
  const good = env.DB; env.DB = { prepare() { throw new Error("down"); } };
  const r = await lookup("EST-2041"); env.DB = good; console.error = log;
  check(r.status === 500 && /office will call you back/.test(r.body.tell_the_customer), "no", r);
});
await test("requests that Retell did not sign are refused", async () => {
  const data = { args: { estimate_id: "EST-2041", outcome: "declined" }, call: { call_id: "x" } };
  check((await post("/tools/save_result", data, { key: "wrong" })).status === 401, "wrong key");
  check((await post("/tools/save_result", data, { at: Date.now() - 6 * 60000 })).status === 401, "old request");
  check((await post("/tools/save_result", data, { body: JSON.stringify(data).replace("2041", "2044") })).status === 401, "changed body");
  check((await est("EST-2041")).status === "open", "something was saved");
});
await test("go ahead: accepted, no more calls, one job for the office", async () => {
  await save("EST-2041", "c1", "go_ahead", { note: "Mornings are best" });
  const e = await est("EST-2041"), t = await tasks("EST-2041");
  check(e.status === "accepted" && e.next_call_on === null && t.length === 1 && t[0].what === "Book the job", "no", { e, t });
});
await test("declined: closed with the reason", async () => {
  await save("EST-2041", "c1", "declined", { note: "Went with another company" });
  check((await est("EST-2041")).status === "declined" && (await callRow("c1")).note === "Went with another company", "no");
});
await test("a question stops the calls until the office has answered", async () => {
  await save("EST-2041", "c1", "office_question", { note: "Is there a discount for paying cash?" });
  const e = await est("EST-2041"), t = await tasks("EST-2041");
  check(e.status === "with_office" && t[0].detail.includes("discount") && whyNotNow(e, start), "no", { e, t });
});
await test("a question without the question is sent back", async () => {
  const r = await save("EST-2041", "c1", "office_question"); check(r.body.ok === false && !(await callRow("c1")), "no", r);
});
await test("call back: a real weekday is saved, bad days are refused", async () => {
  let good = inDays(6); while ([0, 6].includes(new Date(good + "T12:00Z").getUTCDay())) good = addWorkdays(good, 1);
  const saturday = inDays(4);
  for (const bad of [undefined, "Thursday", "2027-02-30", today, inDays(-2), inDays(45), saturday]) check((await save("EST-2041", "c1", "call_back", { call_back_on: bad })).body.ok === false, `accepted ${bad}`);
  check((await save("EST-2041", "c1", "call_back", { call_back_on: good })).body.ok === true && (await est("EST-2041")).next_call_on === good, "not saved");
});
await test("the closing sentence matches what was saved", async () => {
  let day = inDays(7);
  const back = await save("EST-2041", "c1", "call_back", { call_back_on: day }), ask = await save("EST-2044", "c2", "office_question", { note: "Brand?" });
  check(/^I'll call you on Tuesday, /.test(back.body.tell_the_customer) && /office will call you back/.test(ask.body.tell_the_customer), "no", back.body);
  const more = await save("EST-2044", "c2", "office_question", { note: "Brand? Afternoons are best." });
  check(/added that/.test(more.body.tell_the_customer) && (await tasks("EST-2044")).length === 1, "repeats itself", more.body);
});
await test("stop calling me: the customer is off the list for good", async () => {
  await save("EST-2041", "c1", "do_not_call");
  const again = await save("EST-2041", "c1", "go_ahead", { note: "x" });
  const e = await est("EST-2041");
  check(e.do_not_call === 1 && e.status === "stopped" && again.body.outcome === "do_not_call" && !(await tasks("EST-2041")).length, "no", e);
});
await test("stop calling me also counts for the same number written in another way", async () => {
  const a = await DB.prepare("SELECT c.id, c.phone FROM customers c JOIN estimates e ON e.customer_id=c.id WHERE e.id='EST-2041'").first(), n = a.phone.replace(/\D/g, "").slice(-10);
  await DB.prepare("UPDATE customers SET phone = ? WHERE id = (SELECT customer_id FROM estimates WHERE id='EST-2044')").bind(`(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`).run();
  await save("EST-2041", "c1", "do_not_call"); const other = await est("EST-2044");
  check(other.do_not_call === 1 && other.status === "stopped", "still on the list", other);
});
await test("three calls without an answer, then it stops", async () => {
  for (const n of [1, 2, 3]) await save("EST-2041", `c${n}`, "not_available");
  const e = await est("EST-2041"); check(e.attempts === 3 && e.status === "no_reply" && e.next_call_on === null, "no", e);
});
await test("saving the same call twice counts once and keeps the last answer", async () => {
  await save("EST-2041", "c1", "office_question", { note: "Which brand?" });
  await save("EST-2041", "c1", "go_ahead", { note: "" });
  const e = await est("EST-2041"), t = await tasks("EST-2041");
  check(e.attempts === 1 && e.status === "accepted" && t.length === 1 && t[0].what === "Book the job", "no", { e, t });
});
await test("a late call cannot reopen an accepted estimate", async () => {
  await save("EST-2038", "c9", "not_available");
  const e = await est("EST-2038"); check(e.status === "accepted" && e.attempts === 1, "no", e);
});
await test("a call cannot write to another customer's estimate", async () => {
  await save("EST-2041", "c1", "not_available");
  check((await save("EST-2044", "c1", "declined")).body.ok === false && (await est("EST-2044")).status === "open", "no");
});
await test("nobody picked up: the safety net saves it", async () => {
  await ended("EST-2041", "c1", { disconnection_reason: "dial_no_answer", duration_ms: 0 });
  const c = await callRow("c1"); check(c.outcome === "no_answer" && c.saved_by === "safety_net" && (await est("EST-2041")).attempts === 1, "no", c);
});
await test("the customer spoke and the call dropped: a person reads it", async () => {
  await ended("EST-2041", "c1", { transcript: "Agent: Hi\nUser: Yes, but I wanted to ask" });
  check((await callRow("c1")).outcome === "call_dropped" && (await tasks("EST-2041"))[0].what === "Read the transcript", "no");
});
await test("a voicemail greeting is not a customer answering", async () => {
  await ended("EST-2041", "c1", { transcript: "User: Leave a message after the tone", disconnection_reason: "voicemail_reached" });
  check((await callRow("c1")).outcome === "no_answer", "no");
});
await test("a saved result survives the end of the call", async () => {
  await save("EST-2041", "c1", "declined", { note: "Too expensive" });
  await ended("EST-2041", "c1", { transcript: "User: no" }); await ended("EST-2041", "c1", { transcript: "User: no" });
  const c = await callRow("c1"); check(c.outcome === "declined" && c.saved_by === "agent" && c.seconds === 42 && (await est("EST-2041")).attempts === 1, "no", c);
});
await test("a call that ends without its variables is matched by the saved result", async () => {
  await save("EST-2041", "c1", "office_question", { note: "Warranty?" });
  const r = await ended("EST-2041", "c1", { retell_llm_dynamic_variables: undefined, transcript: "User: Thank you" });
  const c = await callRow("c1"); check(r.body.ignored === false && c.seconds === 42 && c.transcript === "User: Thank you" && c.saved_by === "agent", "no", c);
  check((await ended("EST-2041", "c2", { retell_llm_dynamic_variables: undefined })).body.ignored === true && !(await callRow("c2")), "saved a call nobody can match");
});
await test("the call list leaves out everybody who must not be called", async () => {
  const due = await (await get("/due", PASSWORD)).json();
  check(due.map((d) => d.estimate_id).join() === "EST-2041,EST-2044,EST-2047,EST-2049", "wrong list", due);
});
await test("no calls in the evening, at night or on weekends", async () => {
  const e = await est("EST-2041"), at = (h, days = 0) => { const d = new Date(start); d.setUTCDate(d.getUTCDate() + days); d.setUTCHours(h); return whyNotNow(e, d); };
  check(at(18) === null, "daytime refused", at(18));
  check(at(14) === "outside calling hours", "early", at(14)); check(at(2, 1) === "outside calling hours", "evening", at(2, 1)); check(at(18, 4) === "weekend", "weekend", at(18, 4));
});
await test("the office page needs the password and escapes what customers say", async () => {
  await save("EST-2041", "c1", "office_question", { note: "<script>alert(1)</script>" });
  check((await get("/office")).status === 401 && (await get("/office", "nope")).status === 401, "open to anybody");
  const page = await (await get("/office", PASSWORD)).text(); check(page.includes("&lt;script&gt;") && !page.includes("<script>"), "not escaped");
});

await dispose(); rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
