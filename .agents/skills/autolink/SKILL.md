---
name: autolink
description: Add or audit clinically significant SNOMED CT crosslinks in ThaiOML articles, including newly synthesized articles, existing drafts, hub navigation, and corpus-wide linking passes. Use when drafting or revising medical content, running Auto Link manually, resolving terminology mappings, or connecting related topics.
---

# Medical Autolinking

Follow ThaiOML Studio's Auto Link strategy: extract meaningful phrases in context, resolve their intended concepts against active SNOMED CT terminology, and merge verified mappings into `snomed_links`. Use explicit links for deliberate navigation. A linking pass should improve clinical learning without changing article prose.

## Load the current contracts

- Apply [medical-article-workflow](../medical-article-workflow/SKILL.md) for article scope, editing, and review metadata; apply [abbreviation-system](../abbreviation-system/SKILL.md) for abbreviations.
- Read `reference/content-format-specification.md`, especially Terminology behavior and Credit and review history.
- Check `backend/src/backend/services/snomed.py` (Auto Link extraction and resolution), `webapp/src/lib/remark-thaioml-linker.ts` (actual rendering), and `webapp/src/lib/terminology-index.ts` (destinations and stubs). Consult Studio's Auto Link merge in `webapp/src/components/cms/Editor.tsx` and shared validation in `webapp/src/lib/terminology.ts` when needed.

## 1. Select phrases in context

- Read the complete article, including its title, concept ID, body, existing maps and explicit links. For a batch, inventory existing and newly drafted concepts by ID, title, FSN and synonyms before selecting links. Include related existing articles when the requested scope calls for it.
- Extract clinically significant relationships: etiologic organisms, diseases, differential diagnoses, mechanisms, relevant anatomy, complications, drugs/classes, investigations and procedures. Prioritize links that help explain a finding, diagnosis, decision, or classification. Skip generic or incidental words, repeated navigational labels, and low-value links.
- For each candidate, identify the exact surface phrase and the intended canonical English SNOMED term in its clinical context. Match the concept's semantic category and scope, not merely spelling. For example, an organism is distinct from its disease; a diagnostic procedure is distinct from its reagent or result.
- Do not link an article to its own concept, including its synonyms. Do not create a duplicate mapping for an explicitly linked occurrence.
- A map applies to every eligible occurrence of its exact phrase within that article. Omit it if any occurrence means something else; use a longer unambiguous phrase or a deliberate explicit link when an authorized body edit is appropriate. Resolve abbreviations and abbreviated scientific names in context, never by a global alias assumption.
- Automatic matches follow each mapping's case setting, prefer longer overlapping phrases, and use Unicode letter/number/underscore boundaries within individual Markdown text nodes. Prefer case-insensitive matching for ordinary medical terms; retain case sensitivity when capitalization distinguishes abbreviations, organisms from morphology, or other meanings. Inspect newly eligible occurrences in context before broadening an existing mapping. Headings, authored links, images, code, HTML nodes and generated citations/references are excluded from automatic matching. Do not create mappings solely for excluded content.

## 2. Verify concepts

- Prefer ThaiOML's existing terminology tools and exact canonical-name resolution. Studio Auto Link proposes terms, not authoritative IDs; verify every proposed target and its clinical meaning.
- For offline or bulk work, use the available SNOMED CT RF2 snapshot under `backend/data/`. Discover the installed release rather than hardcoding a date. Read the matching Concept and Description snapshots as tab-separated data (e.g. Python `csv.DictReader(..., delimiter="\\t", quoting=csv.QUOTE_NONE)`).
- Require an active concept row (`active = 1`) and an active fully specified name (FSN; description `typeId = 900000000000003001`). For exact names/synonyms, use active descriptions, normalize only for lookup, and check all matching concept IDs before choosing. The stored phrase retains the article's exact spelling and case.
- Use the verified concept and a readable canonical label, normally the verified term without its trailing semantic tag. Prefer existing article IDs where the concepts are equivalent; do not substitute a broader, narrower or different concept just to link to an existing page.
- Cache repeated canonical lookups within a batch. Omit unresolved or ambiguous concepts and conflicting phrase mappings. Never guess identifiers, accept fuzzy results without verification, or assume a currently active description proves that its concept is active. If the terminology source is unavailable, report unverified candidates and leave them unlinked.

## 3. Store and integrate links

Use the terminal JSON container for automatic links, after the teaching text and any reference container:

```thaioml-snomed-links
{
  "Metformin": { "target": "372567009 | Metformin", "matchCase": false },
  "diabetes mellitus": { "target": "73211009 | Diabetes mellitus", "matchCase": false }
}
```

- Merge into the existing `thaioml-snomed-links` container, following Studio's existing-map precedence. A target string retains case-sensitive matching. Use an object with `target` and `matchCase: false` for case-insensitive matching. Consolidate capitalization variants only if they resolve to the same concept and the broadened scope is unambiguous. Preserve valid links, teaching text, references, unrelated frontmatter and editorial metadata. Correct or remove a demonstrably stale, incorrect or ambiguous mapping when within scope; record the reason. Do not silently overwrite a disputed target. Do not add a legacy frontmatter mapping.
- Use explicit `[label](snomed:ID)` links for authored classification trees, hubs, meaningful navigation, headings and intentionally selected occurrences that cannot be represented safely by a global phrase map. Prefer SNOMED links over hardcoded article slugs for coded concepts. Use ordinary internal links for real educational collections without a matching concept; never invent an ID.
- Let the build resolve coded links to existing article destinations or terminology stubs. A verified concept without an article is a valid stub target; editorial drafts are excluded from the public terminology index. No runtime lookup is required for rendering.
- Follow the existing editorial revision workflow. Terminology mappings participate in review fingerprints; changes may invalidate prior approvals even when the body is unchanged. Preserve historical confirmations and human credits, and use the editorial revision path for reviewed/published content. Never fabricate or manually restore current review credit or publish without authorization.

## 4. Scale safely

- Run a final linking pass after related article drafts exist to improve reciprocal clinical discovery where the relationships are actually discussed. Do not insert artificial reciprocal mentions or infer that SNOMED relationships justify rewriting clinical claims.
- For large batches, use the concept inventory and exact aliases to generate candidates efficiently; review them in the full article context. Restrict automated matching to eligible text nodes, use the renderer's boundaries and longest-match behavior, reject collisions and self-links, and inspect a proposed diff before writing. A dictionary scan alone is not clinical disambiguation.
- Use the installed parser/validation tools and preserve unrelated files. If delegating, assign disjoint file sets and share terminology rules. Perform one integrated audit after all workers finish. Re-running a completed pass without new content should produce no changes.

## 5. Validate and report

- Parse YAML and the terminal JSON containers, verify the mapping shape, unique article concept IDs, active concept/FSN for all added or changed IDs, and exact phrase matches in renderable text. Check semantic accuracy, overlaps, self-links, explicit links and ordinary internal destinations; distinguish verified stubs from missing or invalid targets.
- Verify that the body and unrelated metadata are unchanged for a mapping-only edit, that citation keys still resolve, and that intended links render using the actual linker. For a corpus-wide pass, check all in-scope articles and hub reachability, including older articles; run the frontend production build from `webapp/` using `npm run build`.
- Report articles scanned/changed, mappings added/corrected/removed, unresolved or ambiguous candidates, verified stub destinations where relevant, validation results and any remaining editorial review requirement. Do not claim clinical accuracy from structural validation alone.
