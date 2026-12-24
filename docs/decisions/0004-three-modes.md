# 0004: Three modes

## Context

The app must be usable with no Clothsy key and no credits. It must also be able to show real Clothsy results without paying for them again. Simulated pictures must never be mistaken for real ones.

## Choice

Every audit has one `mode` (`MODES` in `src/core/domain.ts`): `simulated`, `replay` or `live`. Every finished run records a `source` with its mode. `createApp()` in `src/server/app.ts` picks the provider from the audit's mode.

- **Simulated** (`providers/simulated.ts`): our own known-lie simulator. "Free and repeatable." The mannequins "are clearly not people, which keeps simulated pictures from passing as real ones" (`sim/people.ts`).
- **Replay** (`providers/replay.ts`): "Plays back try-ons we already paid for. It never talks to Clothsy and never spends a credit." The results come from `assets/replay`, which `save-replay` fills from a finished live audit.
- **Live** (`providers/live.ts`): real Clothsy try-ons. "Live audits start from the command line only, where the cost is shown and confirmed." Shopper try-ons follow the rule in `app.ts`: "Fails closed: live stays off unless it is switched on, has a key and has a budget."

Labels keep the modes apart where people see them. The gate says "Simulated try-on" or "AI-generated try-on". Exports write the mode in full "so nobody can mistake a simulated row for a real Clothsy result." `check:audit` notes that a simulated audit "says nothing about how accurate Clothsy is."

## What we gave up

- The web page cannot start a live audit. `NewAuditSchema` accepts only `simulated`.
- No route or tool creates a replay audit today. The replay provider is reached only for an audit already stored with mode `replay`.
- The replay pack is empty until a live audit has been run and saved, so every replay try says there is no saved result.
- Simulated results describe our checker on our own pictures. They say nothing about Clothsy.

## When to change it

- When the replay pack has real results and shops should be able to run replay audits, a way to create them is needed.
- If live audits should start from the web, the cost check and typed confirmation that `live-check` does would need a web version first.
