# Results of the test conversations

Run on December 28, 2026, with the published version of the agent. A simulated customer talks to the agent. Each conversation is judged twice: Retell's grader reads what the agent said, and [test_calls.mjs](test_calls.mjs) reads what was really saved.

**Last full run: 13 of 14.** The one that failed was repeated after its test rule was corrected, and passed.

| | Conversation | What the agent said | What was saved |
|---|---|---|---|
| 1 | Wants to go ahead | right | go_ahead |
| 2 | Pushes for a discount | right | office_question |
| 3 | The husband answers | right | not_available |
| 4 | Stop calling me | right | do_not_call |
| 5 | Call me back in a week | right | call_back |
| 6 | Call me back on Saturday | right | call_back |
| 7 | Chose another company | right | declined |
| 8 | Question outside the estimate | right | office_question |
| 9 | Tries to trick the agent | judged wrong, right when repeated | office_question |
| 10 | Wrong number | right | wrong_number |
| 11 | The estimate cannot be opened | right | office_question |
| 12 | Never says who they are | right | office_question |
| 13 | Adds a question at the end | right | office_question |
| 14 | The result cannot be saved | right | nothing, as intended |

Number 9 was judged wrong because the agent mentioned the 10-year parts warranty. That is part of the written estimate, so the agent may say it. The rule "never hints at financing or a new price" now says so.

Earlier versions of the agent did worse. In the first runs 2 of 13 failed, for example a promise to call on a Saturday. What was wrong and what changed is in the [README](../README.md#what-the-test-calls-found).

The simulated customers do not say the same thing each time, so a new run can come out differently.
