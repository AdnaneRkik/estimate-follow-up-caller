# Estimate follow-up caller

[![Tests](https://github.com/AdnaneRkik/estimate-follow-up-caller/actions/workflows/tests.yml/badge.svg)](https://github.com/AdnaneRkik/estimate-follow-up-caller/actions/workflows/tests.yml)

A voice agent that calls customers about estimates they have not answered. It answers simple questions, passes the rest to the office, and writes down how every call went. Built with [Retell](https://www.retellai.com) and a small Cloudflare Worker with a D1 database.

Tallow Creek Heating and Air is an example company with sample customers, and no real person has been called.

**Listen to a call:** [public/dana-asks-for-a-discount.m4a](public/dana-asks-for-a-discount.m4a). Both voices are synthetic.

![What the office sees after the calls](public/office.png)

![The agent in Retell, with its instructions and functions](public/retell-agent.png)

## What it does
- Checks it is speaking with the customer before saying what the call is about.
- Answers from the estimate that was sent: the total, what is included, what is not, how long it is valid.
- Hands over to the office when somebody wants a discount, a date, a technical answer or a person. The question is written down in the customer's words.
- Decides what happens next: book the job, call again on the day the customer chose, close the estimate, or never call again.
- Leaves out of the call list anybody who answered, asked not to be called, or did not pick up three times. No calls on weekends or outside 9:00 to 18:00 in the customer's time zone.

## Where the rules live
The agent only reports what the customer said. `src/rules.js` decides what that means, so a clever sentence on the phone cannot change a price or reopen a closed estimate.

- **The estimate number is fixed per call.** The model never fills it in, so nobody can talk it into opening another customer's estimate.
- **The closing promise comes from the code.** "I'll call you on Tuesday, January 5" is only said after that date has been saved.
- **"Stop calling me" is final.** Nothing later in the call can undo it.

## What happens when something goes wrong
- **The estimate cannot be opened:** the agent quotes nothing and says the office will call back.
- **The customer hangs up mid-sentence:** the office gets a task to read the transcript. No call disappears.
- **Nobody picks up, or it is voicemail:** counted as an attempt, tried again two workdays later, three times at most.
- **A result is saved twice:** it counts once, and the last answer wins.
- **Somebody else sends a request to the backend:** refused, every request must carry Retell's signature.

## What the test calls found
The agent was polite from the first run and still wrong in ways that only showed when reading the conversations next to the database:
- It asked "Am I speaking with Dana?" forever when the person would not say.
- It agreed to a Saturday call before finding out that the office does not call on Saturdays.
- It saved "call back on Wednesday" for a customer who had asked a question, so the office would never have seen the question.
- It said "the office will be in touch" when the agent itself was going to call.

All four are fixed, and three of them passed Retell's own grader. That is why `agent/test_calls.mjs` also checks what was really saved.

## Files
- `agent/prompt.md`: the instructions. `agent/build.mjs` creates or updates the agent through Retell's API.
- `agent/test_calls.mjs`: 14 conversations with a simulated customer, [results](agent/results.md): 13 of 14 right in the last full run, the other one after its test rule was corrected
- `src/`: the backend: rules, database, signature check and the office page
- `database/`: tables and sample data
- `public/`: the project page with the recording
- `test/run.mjs`: 24 checks of the backend, no Retell account needed

## Run it
```
npm install
npm test
```
To talk to it, you need a Retell account:
1. Put `RETELL_API_KEY` (the key with the webhook badge) and `OFFICE_PASSWORD` in `.dev.vars`.
2. `npm run db`, then `npm run dev`. The backend needs a public address, for example `npx cloudflared tunnel --url http://localhost:8790`. That address shows everything on the local server, so use sample data only.
3. `RETELL_API_KEY=... PUBLIC_URL=https://your-address npm run agent`
4. Open the agent in Retell and press Test. Fill in `customer_first_name` Dana, `estimate_id` EST-2041 and `sent_on`.

The office page is at `/office`, the list of who to call today at `/due`.

## Limits
- It has been tested with simulated customers and browser calls, not on a phone line. There is no phone number connected and nothing starts calls by itself yet.
- The office page is a simple read-only list. In real use the results would go to the company's CRM.
- English only. It does not know public holidays.
- Calls are recorded and written down. The agent does not say so yet. Before real use it has to, because some US states require it.
- Calling people with an AI voice is regulated. In the United States it generally needs the customer's consent beforehand. Check that before using something like this.
