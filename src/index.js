import { isFromRetell, sameText } from "./signature.js";
import { board, callEnded, findEstimate, saveResult } from "./store.js";
import { whyNotNow } from "./rules.js";
import { officePage } from "./office.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const spokenDate = (d) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

async function tool(name, { args = {}, call = {} }, db, now) {
  const estimate_id = args.estimate_id;
  // The number the call was started with wins. An agent that names another estimate gets nothing.
  const expected = call.retell_llm_dynamic_variables?.estimate_id;
  if (expected && expected !== estimate_id) return json({ found: false, ok: false, message: "This call is about another estimate. Offer a call back from the office." });

  if (name === "get_estimate") {
    const e = await findEstimate(db, estimate_id);
    if (!e) return json({ found: false, message: "The estimate could not be opened. Do not guess any detail. Offer a call back from the office." });
    if (args.right_person_confirmed !== true)
      return json({ found: false, message: "First confirm you are speaking with the customer. Share nothing about the estimate until then." });
    return json({
      found: true, job: e.job, total: `$${(e.total_cents / 100).toLocaleString("en-US")}`, includes: e.includes, not_included: e.not_included,
      sent_on: spokenDate(e.sent_on), valid_until: spokenDate(e.valid_until),
    });
  }

  if (name === "save_result") {
    // Retell's test runs share one call id or have none, so each estimate gets its own test row.
    const call_id = /^call_/.test(call.call_id || "") ? call.call_id : `test-${estimate_id}`;
    const saved = await saveResult(db, { call_id, estimate_id, saved_by: "agent", outcome: args.outcome, note: args.note, call_back_on: args.call_back_on }, now);
    return json(saved); // a refusal is an answer, not a failure: an error status would make Retell try again
  }
  return json({ message: "Unknown tool" }, 404);
}

function officeAllowed(request, password) {
  const [kind, value] = (request.headers.get("Authorization") || "").split(" ");
  if (!password || kind !== "Basic") return false;
  try { return sameText(atob(value).split(":").slice(1).join(":"), password); } catch { return false; }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const now = env.NOW ? new Date(env.NOW) : new Date(); // NOW is only set by the tests

    if (request.method === "POST" && (url.pathname.startsWith("/tools/") || url.pathname === "/call-ended")) {
      const body = await request.text();
      if (!(await isFromRetell(body, request.headers.get("X-Retell-Signature"), env.RETELL_API_KEY))) return json({ message: "Not allowed" }, 401);
      let data;
      try { data = JSON.parse(body); } catch { return json({ message: "Not valid JSON" }, 400); }
      try {
        if (url.pathname === "/call-ended") return json(data.event === "call_ended" ? await callEnded(env.DB, data.call, now) : { ignored: true });
        return await tool(url.pathname.slice("/tools/".length), data, env.DB, now);
      } catch (err) {
        console.error(url.pathname, err);
        return json({ ok: false, tell_the_customer: "The office will call you back." }, 500);
      }
    }

    if (url.pathname === "/office" || url.pathname === "/due") {
      if (!officeAllowed(request, env.OFFICE_PASSWORD)) return new Response("Password needed", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Office"' } });
      const data = await board(env.DB, now);
      if (url.pathname === "/due") return json(data.estimates.filter((e) => !whyNotNow(e, now)).map(({ id, first_name, job, sent_on, time_zone }) => ({ estimate_id: id, first_name, job, sent_on: spokenDate(sent_on), time_zone })));
      return new Response(officePage(data), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    return new Response("Not found", { status: 404 });
  },
};
