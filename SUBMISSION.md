# Submission

Public repository — [virajlokhande0912/twiggy-genie](https://github.com/virajlokhande0912/twiggy-genie). Created 23 December 2026 UTC.

Live app — [Twiggy Genie](https://twiggy-genie-eight-omega.vercel.app)

MCP endpoint — [Streamable HTTP](https://twiggy-genie-eight-omega.vercel.app/mcp), with a Twiggy bearer token.

Evaluator endpoint — `POST https://twiggy-genie-eight-omega.vercel.app/api/eval/token`.

Health — [Production health](https://twiggy-genie-eight-omega.vercel.app/health).

Official intent results — 34/40 in the full run. Two targeted reruns passed. [Evaluation report](docs/EVALUATION.md)

## Project description

Twiggy Genie helps users discover and order simulated meals from a six-city Indian catalogue through a React app or any compatible MCP client.

The same commerce rules enforce diet, allergens, a total budget and expiring checkout confirmation across REST and MCP.

Genie streams model responses and real tool activity, then tracks simulated delivery after explicit user approval.
