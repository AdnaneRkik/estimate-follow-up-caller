const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (c) => `$${(c / 100).toLocaleString("en-US")}`;
const OUTCOME = {
  go_ahead: "Wants to go ahead", declined: "Said no", call_back: "Call back later", office_question: "Question for the office",
  not_available: "Not available", wrong_number: "Wrong number", do_not_call: "Do not call again", no_answer: "No answer", call_dropped: "Call dropped",
};
const STATUS = { open: "Open", accepted: "Accepted", declined: "Declined", with_office: "With the office", no_reply: "No reply", stopped: "Stopped" };

const nextCall = (e) => {
  if (e.do_not_call) return "asked not to be called";
  if (e.status !== "open") return "none";
  if (!e.not_now) return "ready to call";
  if (e.not_now.startsWith("next call is on ")) return e.next_call_on;
  return e.not_now === "estimate has expired" ? "none, expired" : `waiting, ${e.not_now}`;
};

export function officePage({ estimates, calls, tasks }) {
  const who = Object.fromEntries(estimates.map((e) => [e.id, `${e.first_name} ${e.last_name}`]));
  const todo = tasks.filter((t) => !t.done);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Estimate follow-up</title>
<style>
:root{--ink:#17212b;--soft:#5b6875;--line:#dfe5ea;--bg:#f5f7f9;--accent:#b3471d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
main{max-width:1120px;margin:0 auto;padding:32px 20px 60px}h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 10px}p{margin:0;color:var(--soft)}
.card{background:#fff;border:1px solid var(--line);border-radius:10px;overflow-x:auto}table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:10px 14px;border-top:1px solid var(--line);vertical-align:top}tr:first-child th{border-top:0}th{font-size:13px;color:var(--soft);font-weight:600}
.tag{display:inline-block;padding:1px 9px;border-radius:99px;background:#eaeff3;font-size:13px;white-space:nowrap}
.accepted{background:#dcf1e4;color:#14603a}.with_office{background:#fdeadd;color:#8c3410}.stopped,.declined,.no_reply{background:#eceef0;color:#4d5963}.open{background:#e1ecfb;color:#1b4f91}
.task{padding:14px 16px;border-top:1px solid var(--line)}.task:first-child{border-top:0}.task b{color:var(--accent)}details{margin-top:6px}pre{white-space:pre-wrap;font:13px/1.55 inherit;margin:8px 0 0;color:var(--soft)}summary{cursor:pointer;color:var(--soft)}
</style><main>
<h1>Estimate follow-up</h1><p>Tallow Creek Heating and Air, a made-up company. All customers are made up.</p>
<h2>For the office (${todo.length})</h2><div class="card">${todo.map((t) => `<div class="task"><b>${esc(t.what)}</b>: ${esc(who[t.estimate_id])}, ${esc(t.estimate_id)}<br>${esc(t.detail)}</div>`).join("") || '<div class="task">Nothing waiting.</div>'}</div>
<h2>Estimates</h2><div class="card"><table><tr><th>Customer</th><th>Job</th><th>Total</th><th>Status</th><th>Calls</th><th>Next call</th></tr>
${estimates.map((e) => `<tr><td>${esc(who[e.id])}<br><small>${esc(e.id)}</small></td><td>${esc(e.job)}</td><td>${money(e.total_cents)}</td><td><span class="tag ${esc(e.status)}">${STATUS[e.status]}</span></td><td>${e.attempts}</td><td>${esc(nextCall(e))}</td></tr>`).join("")}</table></div>
<h2>Calls</h2><div class="card">${calls.map((c) => `<div class="task"><b>${OUTCOME[c.outcome]}</b>: ${esc(who[c.estimate_id])}, ${esc(c.estimate_id)}${c.seconds ? `, ${c.seconds} s` : ""}${c.saved_by === "safety_net" ? ' <span class="tag">saved after the call ended</span>' : ""}<br>${esc(c.note)}${c.transcript ? `<details><summary>Transcript</summary><pre>${esc(c.transcript)}</pre></details>` : ""}</div>`).join("") || '<div class="task">No calls yet.</div>'}</div>
</main></html>`;
}
