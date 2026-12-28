# Repository agent instructions

Provenance is a Cloudflare Worker + D1 fact library with human review and scoped
MCP access. Keep extraction and verification clients outside the Worker; do not
introduce extraction runtime dependencies into its build or deployment.

## Required fact extraction and verification workflow

When a task involves extracting facts from HTML/web pages, verifying existing
Provenance claims against pages, source evidence, content audits, or contact
detail attribution:

1. Read and follow [grounded-fact-extraction](.cursor/skills/grounded-fact-extraction/SKILL.md).
2. Use the standalone [rendered-page / LangExtract pipeline](fact-extraction/README.md)
   for source evidence. Capture the actual final URL and preserve evidence context.
   Do not claim the pipeline ran when a dependency, model or capture is unavailable.
3. Read [fact-db-mcp](.cursor/skills/fact-db-mcp/SKILL.md) for database interactions.
   For Yext/GBP and hotel entity audits also read
   [property-fact-audit](.cursor/skills/property-fact-audit/SKILL.md).
4. Use scoped MCP tools only for authorised operations. Human review is mandatory
   for pending proposals and authoritative corrections; verification must identify
   the exact existing fact and entity/role. Do not modify approval, use admin
   credentials, mark duplicates, or write directly to D1 during this workflow.

The deterministic checks validate grounding, not factual truth or entity attribution.
If the source or attribution is ambiguous, abstain and report it. Existing structured
listing and deterministic press-sheet extraction workflows may coexist; do not bypass
the evidence gate for webpage-derived agent proposals or findings.

For repository changes, run the relevant existing checks (`npm test`, `npm run build`
for Worker changes; `python -m unittest discover -s fact-extraction -v` for pipeline
changes). Never commit credentials, private snapshots, local run outputs or client
data. Never deploy or change production data merely to exercise a scaffold.
