// Creates the agent in Retell, or updates it when it exists. Usage:
//   RETELL_API_KEY=... PUBLIC_URL=https://your-worker.example npm run agent
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const { RETELL_API_KEY: key, PUBLIC_URL: base } = process.env;
if (!key || !/^https:\/\//.test(base || "")) { console.error("Set RETELL_API_KEY and PUBLIC_URL (https)."); process.exit(1); }
const here = (f) => new URL(f, import.meta.url);
const ids = existsSync(here(".ids.json")) ? JSON.parse(readFileSync(here(".ids.json"))) : {};

const api = async (method, path, body) => {
  const r = await fetch(`https://api.retellai.com${path}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 400)}`);
  return JSON.parse(text);
};

// The estimate number is fixed for the call. The model never fills it in, so nobody can talk it into opening another one.
const estimate_id = { type: "string", const: "{{estimate_id}}", description: "Fixed for this call" };

const llm = {
  model: "tell-1",
  model_temperature: 0,
  start_speaker: "agent",
  begin_message: "Hi, this is Riley, the automated assistant at Tallow Creek Heating and Air. Am I speaking with {{customer_first_name}}?",
  general_prompt: readFileSync(here("prompt.md"), "utf8"),
  general_tools: [
    {
      type: "custom", name: "get_estimate", url: `${base}/tools/get_estimate`, method: "POST", timeout_ms: 8000, max_retry: 1,
      description: "Opens the estimate for this call. Use it once, right after the customer has confirmed who they are.",
      parameters: { type: "object", required: ["estimate_id", "right_person_confirmed"], properties: { estimate_id, right_person_confirmed: { type: "boolean", description: "True only when the person on the phone has clearly said they are the customer" } } },
      speak_during_execution: false, speak_after_execution: true,
    },
    {
      type: "custom", name: "save_result", url: `${base}/tools/save_result`, method: "POST", timeout_ms: 8000, max_retry: 2, // safe to repeat, the call id is the key
      description: "Saves how the call went. Use it on every call, before saying goodbye. Using it again in the same call replaces the earlier result, so put everything in the note.",
      parameters: {
        type: "object", required: ["estimate_id", "outcome", "note"],
        properties: {
          estimate_id,
          outcome: { type: "string", enum: ["go_ahead", "declined", "call_back", "office_question", "not_available", "wrong_number", "do_not_call"], description: "How the call went" },
          note: { type: "string", description: "One or two short sentences for the office: the question, the reason or the wish of the customer. Empty if there is nothing to add." },
          call_back_on: { type: "string", description: "Only for call_back: the day the customer chose, as YYYY-MM-DD" },
        },
      },
      speak_during_execution: false, speak_after_execution: true,
    },
    { type: "end_call", name: "end_call", description: "Hang up. Use it after the goodbye, once save_result has been called." },
  ],
};

const agent = (llm_id) => ({
  agent_name: "Estimate follow-up",
  response_engine: { type: "retell-llm", llm_id },
  voice_id: process.env.VOICE_ID || "retell-Marissa",
  language: "en-US",
  timezone: "America/Denver",
  max_call_duration_ms: 240000,
  end_call_after_silence_ms: 20000,
  reminder_trigger_ms: 8000,
  reminder_max_count: 1,
  voicemail_option: { action: { type: "hangup" } },
  webhook_url: `${base}/call-ended`,
  webhook_events: ["call_ended"],
  boosted_keywords: ["Tallow Creek", "furnace", "ductless", "estimate"],
});

if (ids.llm_id) await api("PATCH", `/update-retell-llm/${ids.llm_id}`, llm);
else { ids.llm_id = (await api("POST", "/create-retell-llm", llm)).llm_id; writeFileSync(here(".ids.json"), JSON.stringify(ids)); }
if (ids.agent_id) await api("PATCH", `/update-agent/${ids.agent_id}`, agent(ids.llm_id));
else { ids.agent_id = (await api("POST", "/create-agent", agent(ids.llm_id))).agent_id; writeFileSync(here(".ids.json"), JSON.stringify(ids)); }
console.log("Agent ready.");
