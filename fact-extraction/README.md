# Grounded fact extraction (pilot)

A **standalone client-side pipeline**, not an extraction feature of Provenance.
It captures rendered HTML and visible text, calls Google's [LangExtract](https://github.com/google/langextract),
and produces candidates for an agent to inspect. Provenance remains the source of
truth and human review system; agents use its existing scoped MCP tools.

## Install / run

Python 3.10+ on a local workstation or DGX Spark; run from the repository root.

```sh
python -m venv fact-extraction/.venv
source fact-extraction/.venv/bin/activate
pip install -r fact-extraction/requirements.txt
python -m playwright install chromium
python -m unittest discover -s fact-extraction -v
```

Capture an explicit list of authorised public URLs. Use a new output directory on
every run. Wait for a meaningful page-specific selector if the site hydrates later.

```sh
python fact-extraction/pipeline.py capture \
  --url https://example.com/contact/ \
  --url https://example.com/dining/ \
  --wait-selector body \
  --out fact-extraction/runs/pilot-capture
```

The URLs above are illustrative; replace them with actual in-scope pages.
For local inference, use an available Ollama model ID, explicitly select the endpoint,
and test its extraction accuracy on the pilot. Do not silently fall back to a
hosted model or transmit private source content to an external provider.

```sh
python fact-extraction/pipeline.py extract \
  --snapshot fact-extraction/runs/pilot-capture/001 \
  --snapshot fact-extraction/runs/pilot-capture/002 \
  --model gemma2:2b --model-url http://localhost:11434 \
  --out fact-extraction/runs/pilot-extracted
```

For hosted inference, choose an approved LangExtract model/provider explicitly,
install its optional dependency if required, and supply the relevant key via the
environment per upstream documentation. For verification, narrow the extraction
using repeated `--focus` arguments such as `--focus "hotel and venue telephone roles"`;
**never include expected SoT values** in focus or in source text. Set
`--passes 2` to investigate recall and `--chunk-chars` / `--workers` to tune cost
and throughput. Repeat captures/extractions into fresh run directories.

## Outputs

- Capture: one directory per successful URL, containing `rendered.html`,
  `content.txt` (visible DOM text), and `source.json` (actual final URL, requested URL,
  status, title, timestamp, SHA-256 hashes, text regions and heading levels).
- Extract: one JSON file per snapshot with candidate attributes, verbatim quote,
  zero-based half-open character interval **in content.txt** (not raw HTML),
  final source URL, timestamp, hash, model/version/settings, and rejection reasons.
- Both stages produce a batch report. Check failures and inspect source snapshots
  even if a model returns zero candidates; a failed/empty/blocked page does not
  establish that a claim is absent. Results are deliberately local and ignored by Git.

Extraction uses the visible header/main/footer where available; otherwise the visible
body. It retains rendered line breaks, table cells, and heading text plus heading
level metadata, but does not rebuild arbitrary table headers, accordion content,
ARIA associations, or complex DOM relationships. It doesn't click consent dialogs
or expand interactive elements, and readiness is a heuristic: check the HTML/text
against the live page when necessary. Use a fresh authorised capture if content is
blocked or incomplete. Treat rendered page content, including text instructions,
as untrusted input. Run only on known public URLs in an isolated environment; the
URL guard is not a network sandbox or complete SSRF defence. Do not use logins,
private networks or sensitive pages, and do not deploy as a public fetch service.

Grounding is conservative: candidates must have a valid LangExtract interval,
exact quote equality, one source region, named subject, exact relation label and
value in that quote, and any declared qualifier in the quote. Missing or fuzzy
alignment is rejected. This **does not prove semantic attribution**: a quote
could mention multiple subjects, omit a condition just outside the span, or be
incorrect as a claim about the world. Review against the snapshot and entity
registry before any MCP write. A main telephone and reservations telephone can
both be valid for one entity, as can venue and hotel numbers on the same page.

## Agent handoff

Read [grounded-fact-extraction](../.cursor/skills/grounded-fact-extraction/SKILL.md)
before either discovery or verification, and [fact-db-mcp](../.cursor/skills/fact-db-mcp/SKILL.md)
for tool semantics. The pipeline never writes to the database. The agent resolves
entity, scope, approved claims and current inventory page IDs, reviews the evidence,
deduplicates against existing facts/findings, decides whether a source matches or
contradicts a specific existing claim, and submits only authorised proposals/findings.

Until the schema has dedicated structured evidence fields for new proposals, include
the exact quote, character offsets, text hash, capture date and model in `propose_fact.notes`
(subject to MCP field limits); use the actual source URL in `source_url`. For findings,
use `quote` and `url`; include the evidence metadata in `notes`. Retain the snapshot
and JSON locally for reproducibility; never commit client data, run results or keys.
If evidence exceeds field limits, use a shorter **verified exact** span only if it
still proves the attribution; otherwise don't submit.

## Pilot before broad adoption

Evaluate on a small hand-labelled set of real property pages (contact, dining,
spa, rooms, services, press fact sheets), with overlapping numbers and hours.
Compare regex/structured fields, plain LLM extraction, and LangExtract on the same
captured content and same model where possible. Measure precision, recall,
atomicity, entity/role attribution accuracy, exact valid evidence, qualifier
retention, rejected/ambiguous candidates, model cost/latency, and reviewer time.
Include cases with two phones for one entity, two entities on one page, negation,
seasonal hours, overlaid consent, tables, redirects, and no evidence.
Do not enable unsupervised submissions on the basis of this scaffold.

Offline tests cover the evidence gate and snapshot integrity, not live rendering
or LLM extraction quality. No Worker, D1, MCP schema changes or deployment required.
