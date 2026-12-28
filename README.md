# Provenance (Agent Fact DB)

**Provenance** is the administrator UI for a Cloudflare Worker + D1 fact library with human review and scoped MCP access. No ChatGPT hosting dependency. The browser interface uses administrator Basic authentication over HTTPS; agents use their own scoped bearer keys.

## Deploy using Cloudflare Workers Builds

1. Create a D1 database named `agent-fact-db` in Cloudflare. Copy its database UUID.
2. Create a Worker by importing this GitHub repository in **Workers & Pages**. Worker name: `agent-fact-db`.
3. Configure the build with Node **24**, build command `npm run build`, deploy command `npm run deploy`, root directory `/`.
4. Add a **build variable** named `D1_DATABASE_ID` with the database UUID. The deploy command writes the real binding to the Wrangler configuration and applies migrations before publishing.
5. Set Worker **runtime secrets** `ADMIN_PASSWORD` (a random password of at least 20 characters) and optionally `ADMIN_USERNAME` (defaults to `admin`). Never put them in source or GitHub. If these are missing, the UI fails closed with HTTP 503. If adding them after the initial deployment, visit the app only after setting them.
6. Open the resulting `workers.dev` URL. Sign in using the administrator credentials. Create a fact list and add facts. No database records are seeded.

The all-zero-shaped UUID in `wrangler.jsonc` is an intentionally unusable placeholder. Deploy refuses to proceed until `D1_DATABASE_ID` is supplied or the placeholder is replaced with a real database ID. The database ID is configuration, not a secret.

An alternative is the manual **Deploy Cloudflare Worker** GitHub Actions workflow: add repository secrets `CLOUDFLARE_API_TOKEN` (Worker edit + D1 edit for your account), `CLOUDFLARE_ACCOUNT_ID`, and repository variable `D1_DATABASE_ID`, then run the workflow. Configure the administrator runtime secrets in Cloudflare. Pushes run validation but do not trigger deployments automatically.

## Local setup / CLI deploy

Requires Node 24+ and npm.

```sh
npm ci
cp .dev.vars.example .dev.vars
# Replace ADMIN_PASSWORD in .dev.vars with a random local password.
npm run dev
```

Wrangler dev uses a local D1 database. `.dev.vars` and local database files are ignored by Git. For remote CLI deployment:

```sh
npx wrangler login
npx wrangler d1 create agent-fact-db
# Put its returned UUID into wrangler.jsonc, replacing the placeholder.
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
# Optional:
npx wrangler secret put ADMIN_USERNAME
```

Secret values are entered at Wrangler's prompt, never as shell arguments. This deployment creates a new, empty database; it does not migrate records from the ChatGPT-hosted prototype.

### Keeping ADMIN_USERNAME and ADMIN_PASSWORD across deploys

Cloudflare Worker **runtime secrets persist across normal deploys**. `npm run deploy` updates code and D1 migrations; it does not clear existing secrets. Keep the Worker name as `agent-fact-db` and reuse the same `D1_DATABASE_ID` so credentials and data stay attached to the same Worker/database.

Before and after a production deploy:

1. Confirm the Worker name and D1 database ID are unchanged.
2. In Cloudflare → Workers → Settings → Variables and Secrets, confirm `ADMIN_PASSWORD` (and `ADMIN_USERNAME` if set) are still present. Values stay hidden; presence is enough.
3. Smoke-test Basic auth sign-in to `/` and `/inventory`.
4. Rotate credentials only with `npx wrangler secret put ADMIN_PASSWORD` (and optional `ADMIN_USERNAME`) at Wrangler's interactive prompt — never as shell arguments, build variables, or CI logs.

Do not rename or recreate the Worker, delete secrets, or put administrator credentials in source or GitHub as part of routine deploys.

## Property/page inventory and bulk review

The administrator UI now includes **Inventory & bulk review** at `/inventory`. This is an operational view across all property collections, rather than a requirement to open each page. Existing `lists` are treated as property collections to preserve current MCP keys and data. Pages can be added with a title, controlled page type and canonical URL. Facts without `page_id` remain property-level; existing facts are **not** automatically assigned.

The Provenance Fact library at `/` and Inventory both support page-aware navigation: select a property, then browse **All pages**, **Unassigned**, or an individual inventory page (with counts). Inventory groups pages by type and includes page search. Portfolio map lives at `/map`.

- Filter by property, page type, page, review status or matching text. Results are retrieved from D1 in batches of 50, with server-side counts and pagination.
- Select facts across multiple result pages and **confirm**, **deny** or **amend** them. Amendments require individual replacement text; denying requires a reason. Each decision creates an individual review-history entry.
- Use **Review all matching** after selecting an explicit status filter to process the entire filtered set in bounded batches. Preview the filter and number of matching facts carefully before submitting. At this prototype stage bulk writes run from the active browser tab and must stay open until completion.
- Assign existing selected facts to an inventory page, without changing approval state. The assignment must stay within the same property.
- Only the authenticated administrator can use these endpoints. MCP credentials retain their existing scoped access. The original fact review and source finding screens remain available at `/`.

Migration `0002_page_inventory.sql` is additive. The existing `npm run deploy` command applies it to D1 before deploying the Worker. **Do not use `npx wrangler deploy` as the Cloudflare Builds deployment command**, as it skips migrations. Back up your remote D1 database before deployment.

**Current limits:** one page association per fact (property-level facts may remain unassigned); single administrator; up to 5,000 page entries in the metadata dropdown; page result fetches capped at 100; bulk-selected server requests capped at 50 facts per transaction. Later enhancements can add multi-page fact relationships, independent client-level permissions, asynchronous bulk jobs, large-inventory page lookup, and richer audit/export views.

## Fact review

Create lists by property, brand or business. Add one claim per fact with an optional source URL.

- **Accept:** approves the original claim.
- **Contest:** requires a reason and excludes the fact from the approved reference.
- **Correct:** saves replacement text and optional notes; the original claim remains visible.
- **Duplicate:** marks a redundant claim (optional link to a canonical fact in the same list) and excludes it from the approved reference. Accepting later clears the duplicate link.

Every review appends a history entry. A stale concurrent review fails with HTTP 409 rather than overwriting a newer decision. Source findings can be **dismissed** (kept for audit, hidden from the default list, blocked from promotion) or restored. Agent advisory assessments never approve facts; `mark_fact_duplicate` is the exception that updates authoritative status for duplicate cleanup. One administrator role is supported in this prototype; multi-user roles are not implemented.

## Property Wikidata profiles

The property view displays an editable Wikidata mapping backed by D1 property metadata. Administrators can open **Import CSV** with the Provenance Wikidata mapping export, review exact property matches, and save ready rows. Candidate mappings remain marked for review. Existing profiles with different values are flagged for manual edits, and unresolved CSV rows are displayed in the import results.

## MCP connection

Use Streamable HTTP at `https://YOUR-WORKER-HOST/mcp` (or `/agent/mcp`) with one header:

```text
Authorization: Bearer <fact-key>
```

Create keys under **Agent access**. Choose `facts:read` and/or `evidence:write`, restrict to selected fact lists, set an expiry, and regenerate or revoke as needed. Unrestricted keys include future lists. Keys are shown once and stored only as SHA-256 hashes. Regeneration revokes the previous key atomically. Administrator credentials do not grant MCP access; agents never receive the administrator password. Caller-supplied identity headers are stripped and cannot bypass authentication.

Tools:

- `get_property_profile`: reads the Wikidata mapping for a scoped `list_id` with `facts:read`.
- `update_property_profile`: edits property metadata with `profiles:write` and access to the target list. Pass `list_id`, the current `revision` (zero for a new profile), and any of `slug`, `wikidata_qid`, `alternate_qid`, `status`, `note`, or `evidence`. Status is `confirmed`, `review`, or `gap`.

- `list_fact_lists`: list collections within the key's scope.
- `get_facts`: takes `list_id`; accepted/corrected facts by default. Optional `include_unapproved` returns all states, explicitly labelled. Includes `page_id` when set.
- `list_pages`: takes `list_id`; returns inventory pages with fact counts plus the unassigned count.
- `record_source_finding`: takes `fact_id`, `url`, `quote`, `party` (`first`, `second`, `third`), `verdict` (`matches`, `contradicts`, `unclear`), optional `notes`.
- `list_source_findings`: lists existing findings within a scoped fact list, with finding IDs. Dismissed findings are omitted unless `include_dismissed` is true.
- `dismiss_source_finding`: takes `finding_id`, optional `notes`, or `restore: true` to undismiss. Dismissed findings stay for audit but leave default lists and cannot be promoted.
- `propose_fact`: submits `list_id`, `topic`, `claim`, optional `source_url`, `notes`, `page_id` as a **pending** fact.
- `assign_facts_to_page`: takes `fact_ids` (1–100) and `page_id`, or `unassign: true` to clear page links. Same-property only; does not change review status.
- `assess_fact`: records an agent `confirm` or `contest` assessment against `fact_id` with mandatory `notes`. This does **not** alter the authoritative approval state.
- `mark_fact_duplicate`: takes `fact_id`, current `revision`, mandatory `notes`, optional `canonical_fact_id`. Sets status to `duplicate` and excludes the fact from the approved reference. Requires `facts:assess`.
- `promote_source_finding`: takes an existing `finding_id`, `topic`, `claim`, optional `notes` or target `list_id`; creates one pending fact preserving the original finding URL and a provenance link. Repeating a promotion returns the existing fact. Dismissed findings must be restored first.

**Permissions:** use `facts:read` for lists/facts/pages; `evidence:read` to list findings; `evidence:write` to record or dismiss findings; `facts:propose` to propose, promote or assign pages; `facts:assess` to confirm/challenge a fact or mark duplicates. Assign minimum scopes and explicit list IDs to each key. Existing keys retain their old scopes; regenerate to add capabilities.

**Human approval remains mandatory for accept/correct/contest.** Agents' confirmations/contests are stored separately as advisory assessments. `mark_fact_duplicate` does update authoritative status so agents can clear redundant claims. Pending, contested and duplicate facts remain excluded from default `get_facts` results. The Source findings screen supports **Promote**, **Dismiss** and **Restore**. A source finding still references a fact in the current schema, so truly standalone discoveries should first be submitted through `propose_fact`; the promotion action is for creating a distinct claim based on a finding about an existing fact.

Example initialize request:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"fact-auditor","version":"1.0"}}}
```

The MCP client must support configurable bearer headers. No OAuth flow, long-lived SSE stream, browser cross-origin API or session persistence is implemented. Both supported MCP endpoints are stateless JSON-RPC over HTTP.

## Grounded webpage extraction (pilot)

For webpage-derived fact discovery or verification, agents follow the repository [grounded-fact-extraction skill](.cursor/skills/grounded-fact-extraction/SKILL.md) and [agent instructions](AGENTS.md). The standalone [Python pipeline](fact-extraction/README.md) captures rendered HTML and visible text, uses LangExtract to identify atomic, evidence-backed candidates, then validates exact source spans. Agents resolve subject/role, review evidence, and use the existing scoped MCP to propose pending facts or record findings against accepted/corrected claims. No changes to Worker, D1 or the existing press-sheet/structured-listing clients are required.

## Source verification workflow

The agent reads approved facts, searches using its own DataForSEO connection, runs the grounded extraction pipeline on candidate web pages, reviews the actual source and entity attribution, and records a quotation and comparison. First-party = owned; second-party = partner or managed listing; third-party = independent. Establish the actual relationship; hostname alone is insufficient.

The app does not run searches or independently fetch/verify submitted quotations. Treat classifications and comparisons as agent-submitted evidence for human review. Reference URLs are not fetched server-side.

## Portfolio hydration (English FS properties)

Discover English hotel/resort press kits, build SF-shaped seed JSON, import pending facts with inventory pages, then run Yext/GBP listing audits:

- Ops guide: [docs/fs-portfolio-hydration.md](docs/fs-portfolio-hydration.md)
- Registry: [data/fs-properties.json](data/fs-properties.json)
- Seeds: `seeds/{slug}-facts.json`
- Listing reports: `audits/listings/{slug}/REPORT.md`

```sh
node scripts/discover-fs-properties.mjs
node scripts/build-property-seed.mjs --pilot   # or --all-open
FACT_DB_URL=… ADMIN_PASSWORD=… node scripts/import-fs-seeds.mjs --pilot
node scripts/run-listing-audit-batch.mjs --pilot
```

## AI search conflict provenance

Separate from Yext/GBP listing audits: web-grounded models are asked what the live web says vs accepted SoT, with **all** contradicting URLs collected (domain + path). Smoke evidence favours `gpt-5.6-luna` atomic checks with **five repeats** per fact (`ever_contradicts` + unioned sources). Rough cost ~**$0.07/fact** under OpenAI Luna + `web_search` (search fees dominate). Deferred for the portfolio hydration wave.

Docs and runners: [docs/ai-search-conflict-provenance.md](docs/ai-search-conflict-provenance.md), [audits/ai-search/](audits/ai-search/). Local inference can replace the LLM bill but still needs a grounding/search path for live URLs.

## Checks and limits

```sh
npm test
npm run build
```

Tests cover reviews, correction history, concurrency, CSRF, key permissions, list isolation, expiry, regeneration, revocation, header spoofing and secret redaction, plus fact proposals, agent assessments and source-finding promotion. Build performs a Wrangler dry run. CI uses Node 24.

UI limits: 2,000 facts and 1,000 recent reviews/findings. MCP: 500 facts per list. Pagination, automatic search scheduling, review-date reminders and evidence resolution are not yet implemented. Use Cloudflare rate limiting/Access policies as needed for your environment; do not place an interactive Access gate in front of MCP unless the agent is also configured for that gate.
