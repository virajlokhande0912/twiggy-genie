# Submission

Public repository — [virajlokhande0912/twiggy-genie](https://github.com/virajlokhande0912/twiggy-genie). Created 23 December 2026 UTC.

Live app — [Twiggy Genie](https://twiggy-genie-eight-omega.vercel.app)

MCP endpoint — [Streamable HTTP](https://twiggy-genie-eight-omega.vercel.app/mcp), with a Twiggy bearer token.

Evaluator endpoint — `POST https://twiggy-genie-eight-omega.vercel.app/api/eval/token`.

Health — [Production health](https://twiggy-genie-eight-omega.vercel.app/health).

Final verification and remaining limitations — [Pre-submission audit](docs/PRE-SUBMISSION.md).

The pre-submission evaluator passed **31 of 40 published intents**. The original 34/40 baseline used earlier assertions. [Dated results and per-case evidence](docs/EVALUATION.md#pre-submission-rerun-on-26-december-2026)

Five-minute demonstration and preparation — [Walkthrough](WALKTHROUGH.md).

## Project description

Twiggy Genie helps users discover and order simulated meals from a six-city Indian catalogue through a React app or any compatible MCP client.

The same commerce rules enforce diet, allergens, a total budget and expiring checkout confirmation across REST and MCP.

Genie streams real tool activity and cart updates, delivers the completed model reply, and tracks simulated delivery after explicit user approval.
