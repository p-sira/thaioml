# Content Format Specification

Canonical contract for ThaiOML article storage and rendering. Keep this document and the [example article](examples/diabetes-mellitus.md) synchronized in the same change whenever metadata, serialization, citation rules or rendering support changes. Check the implementation and [author guideline](../webapp/content/docs/guidelines/author-guideline.md) before changing this contract.

## Storage and workflow

Articles use Markdown with YAML frontmatter; Git is the source of truth. Public Fumadocs rendering is independent of FastAPI and PostgreSQL.

End each article file with exactly one LF newline and no additional empty line. Studio normalizes terminal newlines on save. Adding or removing terminal newlines alone does not alter the medical review fingerprint or publication version.

| Content | Path | Branch |
| --- | --- | --- |
| Editorial drafts | `editorial/{slug}.md` | `editorial` in the configured private content repository |
| Published articles | `articles/{slug}.md` | `editorial` in the configured private content repository |
| Public policies | `webapp/content/docs/guidelines/{slug}.md` | `main` |
| Developer specification and examples | `reference/` | `main`, through a development PR |

Workflow states are `pitch → accepted → drafting → in_review → approved → published`. Studio displays the saved stage and offers actions according to assignment and role. The proposer edits pitch details. Only the active author edits article content in Drafting. Reviewers annotate the saved revision in review, can return it to Drafting with the current comments, and can confirm the revision to move it to **Ready for editorial check** (`approved`). An editor can also approve the saved revision. Editors publish the saved approved revision, and administrators and the editor-in-chief can override the stage of saved content with an active author. Review remains optional for publication. Publication atomically writes the article and referenced figures into the published directories, removes the draft, and updates the editorial index in the same private repository commit. The trusted application deployment imports published content from a pinned commit. Revisions of published articles are prepared in private editorial staging while the preceding published revision stays available.

## Frontmatter

| Fields | Shape and purpose |
| --- | --- |
| `title`, `review_status` | Required strings: title and workflow state. Preserve legacy statuses when editing older articles. |
| `snomed_id`, legacy `id` | Verified concept ID stored as a string. The public Article details popover shows the ID when available. New Studio drafts use `snomed_id`; do not normalize unrelated legacy files. |
| `snomed_fsn`, `type` | Optional strings: SNOMED fully specified name and category (`disorder`, `drug`, `substance`, `procedure`, `anatomy`). |
| `parents`, `synonyms`, `tags` | Optional string arrays. `synonyms` contains nonblank alternative names and abbreviations for the article's own concept; Studio and public library search index these aliases, including aliases shared by multiple concepts. Terminology IDs remain strings. |
| `editorial_division`, `editorial_section` | Optional string arrays for overlapping Studio virtual folders. New section labels use the full `Division / Section` path. Existing scalar and custom labels are supported. |
| `abstract` | String: concise, reader-facing article summary (also used for editorial pitches and published article-link previews). |
| `ai_assistance` | AI declaration: `none` (explicitly declared no substantive AI assistance), `assisted` (AI contributed, extent of drafting not established), `ai_drafted` (AI contributed to drafting or evidence synthesis), `ai_generated` (AI generated the entire initial draft), or `unknown` (not documented). Only the active author or editor may change it. |
| `active_author`, `assigned_editor` | Clerk user ID strings identifying current workflow assignments. |
| `authors`, `editors` | Cumulative arrays of credited contributors’ Clerk user IDs, independent of current assignments. |
| `author_contribution` | Optional publication assessment `{ weight, rationale? }`. Valid weights are 0, 0.5, 1, 2, and 3. A rationale of up to 500 characters is required at 2 and 3. Only the publication action can set it. Legacy publications may omit it. |
| `assigned_student_reviewers`, `assigned_reviewers` | Clerk user ID arrays for current student and qualified reviewer assignments, respectively. |
| `student_reviewers`, `reviewers` | Server-derived Clerk user ID arrays for valid completed student and qualified reviews of the current revision, respectively. |
| `contributor_names` | Server-maintained display labels keyed by Clerk user ID. Public credits link to the ID and show the saved display label. |
| `review_history` | Array of server-recorded confirmations: `{ reviewer, kind, revision, reviewed_at, recorded_by }`; see below. |
| `reviewer_qualifications` | Optional server-derived map of verified qualification snapshots keyed by the Clerk IDs of qualified reviewers credited for the current revision. |
| `last_medical_review` | Optional server-derived ISO date of the latest valid qualified review of the current revision. No current qualified review means no current review date. |
| `comments` | Optional array of [CommentThread](../webapp/src/types/editorial.ts) records; see comment anchors below. |

Unknown frontmatter is preserved by Studio saves. The Fumadocs schema explicitly retains `id` and `snomed_id` for build plugins, `synonyms` for search, and `type`, the four completed credit arrays, `contributor_names`, `reviewer_qualifications`, and `last_medical_review` for public display. The contributor index reads completed public credits directly during the build. Assignments and review history remain editorial metadata. Other custom fields are not automatically exposed by the public content loader. Implementation: [source configuration](../webapp/source.config.ts).

### Calculators

The [calculator example](examples/calculator.md) uses the same paths, stages, credits, review fingerprint and publication history as an article. Omit `content_type` for ordinary articles. Set it to `calculator` at pitch or during drafting, independently of the SNOMED category in `type`. The `calculator` YAML mapping is required from submission onward. The published catalog carries only the discriminator alongside existing summary fields. The static /calculators/ page links to the canonical article URLs.

See the [author guide](../webapp/content/docs/guidelines/author-guideline.md#calculators) for fields and the [shared schema](../webapp/src/lib/calculator.ts) for limits. Numeric inputs accept decimals. A choice supplies its numeric value. Use unique input IDs matching `[a-z][a-z0-9_]{0,39}`. Arithmetic uses JavaScript numbers and rounds only the displayed result. Each example must reproduce the expected numeric value at that precision or the exact formatted string. Date inputs and date outputs use quoted ISO calendar dates. Date arithmetic counts UTC days since 1970-01-01. The `weeks_days` output accepts an integer from zero through `maxDays` and displays completed weeks and remaining days. Studio Preview and public pages use the same client component.

### Structured article-body containers

After all teaching text, store optional references and automatic SNOMED mappings in separate root-level fenced JSON containers, in that order. The opening fence language is exactly `thaioml-references` or `thaioml-snomed-links`; close each fence and keep all containers at the end of the document. At most one of each is permitted. The containers are reserved storage, not rendered code. Their payloads are a reference-record array and a phrase-to-target map, respectively. A mapping value is either a legacy case-sensitive target string (`ID | label`, or `ID`) or an object with `target` (the same string) and boolean `matchCase`.

Studio extracts both containers before loading the rich-text editor. References populate the References panel; SNOMED mappings populate the Medical term links section and the Auto Link merge. The shared parser reconstructs the logical article for validation, medical review fingerprints, and publication version history. The Markdown compiler removes the containers before generating citations, bibliographies and automatic links. The Studio dashboard index needs only the YAML metadata; neither container is included in it. Do not put `references` or `snomed_links` in frontmatter. Legacy frontmatter is readable only for the one-time migration and immutable historical Git revisions. A storage-only migration preserves existing approvals and publication versions.

### Publication versions and dates

Publication metadata is derived at build time from the first-parent history of the private content repository's `editorial` branch, using the publication commit's UTC committer date. It is not written into article frontmatter. The first committed `published` revision is Version 0 if it declares `ai_generated` and has no human author credits. An autonomous Version 0 credits thaiomlbot through the AI disclosure and preserves the private editorial draft and its assignments. Its first human-authored publication advances to Version 1. Other articles begin at Version 1. Each subsequent published revision with a different medical review fingerprint increments the version and updates the last-modified date. Administrative-only changes, and drafts do not advance it. The first-published date remains unchanged. Credits and medical review dates continue to come from frontmatter.

Below the article title, a compact row shows the version and latest substantive modification date. Its Article details popover and the article footer show the same complete publication metadata and available credits and medical review date. Studio's individual article editor shows the publication information from the deployed library build, which may lag recent publication commits. Uncommitted articles or substantively modified working copies do not receive publication dates or versions. Full content Git history is needed for accurate historical version counts; article paths are treated as stable identities. Do not invent dates or manually add derived publication fields.

### Studio virtual folders

New article filenames use the selected canonical concept name in kebab case followed by its SNOMED CT ID, so distinct concepts sharing an abbreviation receive distinct filenames.

Article storage and slugs remain flat. Studio builds overlapping folders from explicit editorial divisions and sections, selected concept parents and tags, and classification links in recognized educational hubs. For example, an article may appear in both Microbiology / Bacteria and Infectious Diseases / Microbiology / Bacteria. Folder counts deduplicate articles within each folder; All articles includes every accessible draft. Search, workflow status and assignment tabs filter the selected folder. Uncategorized contains drafts without a folder.

Active authors and editors can browse or type a division name, section name, or full path in the **Specialties** picker. Selecting a division opens its sections to the right, where they can choose a section or select the division name at the top to add it alone. Selecting a section displays one badge for the full path and saves both the division (such as `Medicine`) and the section path (such as `Medicine / Endocrinology and Metabolism`). Removing the last section badge for a division also removes its division label. An article can belong to multiple folders. During migration, articles need explicit folder labels to appear under their selected specialties. Studio validates new labels against the [editorial taxonomy](../webapp/src/lib/editorial-taxonomy.ts) and preserves existing labels until removed.

The clinical groups draw on the [Medical Council of Thailand's specialty and subspecialty listings](https://tmc.or.th/tcgme/file_download/%E0%B8%AA%E0%B8%B2%E0%B8%82%E0%B8%B2-%E0%B8%AD%E0%B8%99%E0%B8%B8%E0%B8%AA%E0%B8%B2%E0%B8%82%E0%B8%B2%20%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B9%81%E0%B8%9E%E0%B8%97%E0%B8%A2%E0%B8%AA%E0%B8%A0%E0%B8%B2%E0%B8%A3%E0%B8%B1%E0%B8%9A%E0%B8%A3%E0%B8%AD%E0%B8%87%20TMC.pdf) and the [Royal College of Physicians](https://www.www2.rcpt.org/web/content/about-rcpt), [Royal College of Pediatricians](https://www.thaipediatrics.org/700/), and [Royal College of Orthopaedic Surgeons](https://www.rcost.or.th/th/%E0%B8%AD%E0%B8%99%E0%B8%B8%E0%B8%AA%E0%B8%B2%E0%B8%82%E0%B8%B2) groupings. Medical Science groups preclinical disciplines for Studio.

Division and section editor access uses explicit labels. Section scopes match the full stored label, so `Medicine / Cardiology` and `Pediatrics / Cardiology` have independent scopes. Studio derives extra folder membership from hubs the viewer can access. Changes to folder placement leave assignments, file paths, and medical review validity intact. An author who also holds a scoped editor role cannot relabel an existing draft to grant themselves editorial access.

### Credit and review history

Authors receive cumulative credit for original content or substantial revisions; editors receive cumulative credit for editorial contributions. The same person can be an author and editor. The current assignments identify who is responsible for a workflow step. They do not establish completed contribution or review credit.

The publication editor confirms the article’s weight for [author awards](../webapp/content/docs/guidelines/certificate-guideline.md#author-awards). Studio stores that assessment with the published revision and carries it into later drafts for reference. A weight or rationale change alone leaves the medical review fingerprint and the public article version unchanged. The published catalog carries the numeric weight, and the rationale stays in the editorial repository.

A student reviewer must hold the Clerk role `student_reviewer` and be assigned to the article in `assigned_student_reviewers`. A qualified reviewer must hold the role `reviewer` and be assigned in `assigned_reviewers`. Both must be independent of the credited authors. A qualified reviewer may also be an editor if independent of the authors. Studio filters reviewer selection by role; the server validates new assignments and removes reviewer assignments when a reviewer becomes an author. The server authenticates the acting user and validates the assignment, role, independence, and current revision again when recording a review. Student reviewers confirm their own reviews. An editor or administrator may explicitly record confirmation received from an assigned qualified reviewer for that revision; the actual reviewer receives the review credit.

Each completed review record contains:

| Field | Meaning |
| --- | --- |
| `reviewer` | Clerk user ID of the human who completed the review. |
| `kind` | `student` or `professional`. |
| `revision` | Opaque fingerprint computed by the server for the substantive content reviewed. |
| `reviewed_at` | Server-recorded ISO timestamp of the confirmation. |
| `recorded_by` | Authenticated Clerk user ID of the reviewer or the editor/administrator recording a proxy confirmation. |
| `qualifications` | Optional snapshot of the qualified reviewer’s verified Clerk medical credentials at confirmation, containing `verifiedMD` and `specialties`. Student reviews and older records may omit it. |
| `source_commit` | Optional server-recorded Git commit containing the saved draft that was reviewed. Older records may omit it. Used only to retrieve the comparison baseline; does not establish review credit. |

The server computes the revision fingerprint conservatively from the body, author list, and content metadata, including references and terminology links. Assignment changes, editor credit, virtual folder division/section changes, and comments alone do not invalidate reviews; safe normalization of comment wrappers avoids treating annotation-only edits as substantive changes. Editors must return approved articles to Drafting before the active author changes the content or an editor adds author credit. Changes to the fingerprint invalidate current review credit. Earlier records remain in `review_history`. The server derives current review arrays, reviewer qualifications, and the medical review date from the valid confirmations; these fields cannot be supplied as proof of review by a client. Editorial approval and legacy status labels do not establish review credit. The stage override does not change review confirmation requirements. Article credits display saved verified degrees and specialties from those confirmations. Later profile edits do not update an earlier snapshot, and Studio does not backfill qualifications for legacy records.

For example, if one student writes an article and another independently reviews it, the first is an author and the second receives student review credit for that revision, which becomes approved. If the second student later substantially expands the article, both are credited as authors; the original student review remains historical. The revised article needs renewed approval. If a professor completes a review, the current credit lists both authors and the professor as reviewer, with no current student review unless another eligible student reviews the revised article. Alternatively, an editor or administrator may approve the new saved revision without creating any review credit.

An autonomous release may publish a fully AI-generated article as Version 0 without human contributor credits, review credit, or a medical review date. Keep the editorial draft available for the human publication workflow. For human publication, a contributor verifies and accepts responsibility for the content. Record the cumulative AI contribution in `ai_assistance`; credit the responsible contributor and complete the declaration before submission for review or publication. Article details and the footer describe AI's role alongside human credits. AI declaration corrections alone do not change medical review fingerprints or publication versions. Legacy `ai_assisted` and free-text declarations are read for compatibility, but new saves use only the controlled field. Normal approval and publication rules apply to human publication. Never fabricate review records in Markdown or convert legacy assignments into historical confirmations.

## Body and inline formatting

Store the article title exclusively in YAML `title`. Studio exposes the same editable title above the body and in Metadata; Markdown mode edits only the teaching body. Public articles and Preview render the title as an H1. Use H2 or lower for teaching sections. An exact redundant leading H1 from older storage is ignored by rendering and review fingerprints; removing it alone preserves review and publication history.

Use nested bullets, **bold** key findings and thresholds, and the disease sections `Introduction`, `Pathophysiology`, `Presentation`, `Evaluation`, `Treatment`, `Complications`. Keep core clinical text in English; Thai supports mnemonics and localized terms. Place visuals and exam alerts within the relevant bullet hierarchy.

Published articles and Studio Preview automatically render section headings (levels 2–6) and items containing nested lists with a disclosure chevron at the right edge of the line. All groups start expanded; readers can collapse a heading's section (including its subsections) or the nested list and following blocks within an item. Headings, parent text, links, citations, bullets and numbering remain visible. Ordinary Markdown headings and indentation are sufficient, as demonstrated in the example article.

| Feature | Stored syntax |
| --- | --- |
| Highlight | `<mark data-highlight="emerald">text</mark>` |
| Text color | `<span data-text-color="red">text</span>` |
| Information marker | `<span data-article-info="information" data-info-text="Explanation.">i</span>` |
| Mnemonic | `<span data-article-info="mnemonic" data-info-text="Memory aid.">⚡</span>` |
| Treatment marker | `<span data-article-info="treatment" data-info-text="Administration details.">💊</span>` |
| Open comment | `<mark data-comment-id="comment_example">text</mark>` |
| Resolved comment | `<mark data-comment-id="comment_example" data-resolved="true">text</mark>` |
| Manual terminology link | `[Diabetes mellitus](snomed:73211009)` |
| Ordinary link | `[Guideline](https://example.org/guideline)` |
| Managed image | `![Descriptive alt text](/api/media/article-slug/SHA256.png "Caption; Creator: Author; Source: Original work; License: CC BY 4.0")` |
| Managed image with display size | `![Descriptive alt text](/api/media/article-slug/SHA256.png#size=large "Caption; Creator: Author; Source: Original work; License: CC BY 4.0")` |
| Flowchart | A fenced `mermaid` block inside a bullet. |
| Exam alert | A nested blockquote starting with `[!IMPORTANT]`, followed by `**High-Yield (NL):**`. |

Highlight colors: `amber`, `emerald`, `sky`, `purple`, `rose`, `accent`. Text colors: `default`, `muted`, `accent`, `blue`, `green`, `amber`, `red`, `purple`; `default` removes the color mark. Studio serializes corresponding theme classes as well as the data attributes. Escape comparison signs in inline HTML (`&lt;`, `&gt;`).

### Inline markers

Store each marker as an inline span in a paragraph or table cell. Follow `data-article-info` with `data-info-text`. Encode line breaks as `&#10;` and escape HTML attribute characters and table pipes, including `&#124;` for a literal pipe.

| Marker | `data-article-info` | Span content |
| --- | --- | --- |
| Information | `information` | `i` |
| Mnemonic | `mnemonic` | `⚡` |
| Treatment | `treatment` | `💊` |

All three Studio controls open the same rich-text note editor. Bold, italics, SNOMED links, and optional citations from the article's References panel appear directly in the editing field. When using Markdown mode, append `data-note-format="markdown"` to enable those inline constructs within the note. For example, `<span data-article-info="mnemonic" data-info-text="**A** for A1c&#10;Source [@guideline]." data-note-format="markdown">⚡</span>`. Notes without that attribute are literal text. Citations in notes follow the article's first-citation order, count as uses of their references, and link to the same bibliography. SNOMED links use the article and stub destinations. Preview, published articles and print display the formatting.

Select an existing marker in Studio to view, edit or remove its note. The existing `institution-dependent` and `additional-information` kinds appear as Information and are saved as `information` when edited. Keep indications, treatment selection, urgent dosing and timing, critical thresholds, contraindications and essential safety instructions visible in the teaching text.

### Legacy treatment annotations

Previously saved `<span data-treatment-details="Administration details" data-treatment-refs="guideline">drug or regimen</span>` annotations retain their selected text, plain-text details, terminology links, and bibliography references on reads and Markdown round trips. Studio opens them in the shared note editor. Saving an edit places a treatment marker after the original wording, preserves its inline formatting, and carries its existing references into the note as editable citations. Removing the note leaves the original wording in the article.

### Tables

Press Enter inside a Studio table cell to add a line break. Studio stores each break as `<br>` within the same Markdown row, and Preview and public articles display it on a new line.

Use pipe tables with an optional single header row, a rectangular grid and one paragraph per cell. Start with the delimiter row for a headerless table, such as a spatial grid. Inline formatting, SNOMED links, citations, literal escaped pipes and column alignment are supported. Ordinary tables use GFM syntax; headerless tables and merged cells use MultiMarkdown syntax. Consecutive closing pipes (`||`) extend a cell across columns, and `^^` continues the cell above into the next body row. Keep a space between pipes for an ordinary empty cell. In Studio, use Markdown mode to create a grid without header cells. Select adjacent cells and use Merge cells or Split cell; vertical merges cannot cross the header/body boundary. When merging populated cells, their paragraphs are joined with line breaks. Complex HTML tables and multiple block elements per cell remain unsupported. Studio blocks saves of changed bodies when a table cannot be serialized and parsed back without changing its structure or cell content. Metadata-only saves preserve the original Markdown body.

```markdown
| Category | Finding | Context |
| --- | --- | --- |
| First | A | B |
| ^^ | C | D |
| Second | Shared finding and context ||
```

```markdown
| --- | --- |
| Upper left | Upper right |
| Lower left | Lower right |
```

### Media

Keep existing external figure source links as ordinary Markdown links. Studio's Article media control can insert a source link without downloading it, import a direct HTTPS image URL in the browser if the source permits CORS, or upload a PNG, JPEG, WebP or GIF attachment (maximum 5 MiB and 20 registered images per article). Managed images need descriptive alt text and a caption with creator, source and license. Verify reuse rights and remove unauthorized patient information, including identifying metadata, before uploading. Git stores the original bytes using an article-specific path containing the SHA-256 digest and raster extension. No remote images are fetched during the library build. SVG is excluded from uploads.

Choose a display size when inserting a managed image, or double-click or double-tap an existing image to open Edit image details. The dialog edits the selected occurrence’s alternative text, caption, creator, source, license, notes and display size together; apply the changes and save the article as usual. The presets cap the rendered width at Small (240 px), Medium (400 px, default), Large (640 px), or Full width (available content width). Images shrink to fit narrow containers and retain their aspect ratio and original bytes. While loading, figures reserve a responsive 4:3 placeholder at the selected width; alternative text appears if the image fails or has not loaded within 15 seconds of entering the viewport. Studio, Preview and public articles place consecutive standalone figures side by side when their rendered widths fit, wrapping to new rows as needed. Full width figures occupy their own row. Figures remain centered, with left-aligned captions constrained to the width of each image. Printed figures and captions are kept together where space permits. The optional Markdown URL fragment `#size=small`, `#size=medium`, `#size=large` or `#size=full` applies to the individual occurrence; omitting the fragment selects Medium. The fragment participates in the article body and review fingerprint but is excluded from storage paths, requests, asset identity and AI input. No media reupload or inventory change is needed to resize a figure.

Enter separate mandatory alternative text, clinical caption, creator, source (source page or original work), and license fields for every new or revised attribution. Select the precise Creative Commons variant and version, CC0, Public domain, or Other documented permission with specific reuse terms. Record modifications and additional attribution details in Notes where applicable. The Markdown title uses `Caption; Creator: name; Source: source; License: license; Notes: optional details` (omit Notes if empty). Studio and public articles display the clinical caption alone; clicking the image in the public article or Studio Preview opens an enlarged view with the complete attribution, source and license links where available, and access to the original image. Printed articles include the full attribution. Existing prose captions with recognizable licenses remain intact and readable until explicitly separated into fields; new or revised attributions must use the structured format. The server validates the fields on saves and publication; a display-size change does not require rewriting an existing attribution. This is a completeness check, not independent verification of reuse rights.

The server owns the `media_inventory` map (content-hash filename to `available` for a private upload or `retained` for an inherited published copy). Do not hand-edit this field. Uploads and deletions require a saved draft and the active author or editor role. Remove all uses of an image and save the article, then delete its unused registration from the media panel. Private file and inventory changes are atomic Git commits. Inherited published copies remain public until the revised publication is deployed. Publication blocks unused private uploads, copies only referenced assets alongside approved Markdown, removes obsolete published assets and the private article and its registered private copies in one commit. Deletion from a branch does not erase earlier Git commits. Caption, alt text and the content-addressed image path participate in the review fingerprint; inventory-only changes do not. Replacing a figure requires a different image ID and renewed review. Studio checks image serialization round trips on body saves. Direct third-party embeds and raw HTML media are not supported for Studio writes; ordinary source links remain supported.

Separately licensed third-party figures may be reproduced in the noncommercial educational library when their license and patient privacy permit it. Retain the specific license, creator and source in each caption; do not alter NoDerivatives images. The AI pipelines are text-only: remove all managed image embeds, including alternative text, captions and paths, before RAG chunking or Auto Link prompts. Authored teaching prose and ordinary citations remain. Unsupported media syntax fails closed. No media file or external figure link is fetched for AI ingestion. Any future multimodal ingestion requires a separate, explicit license-eligibility policy and must exclude noncommercial third-party figures from commercial AI use.

Comment anchor IDs must match frontmatter threads. A thread has `id`, `createdAt`, `author`, `content`, `status` (`open` or `resolved`) and `replies`; optional fields include `highlightedText`, `resolvedBy`, `resolvedAt`, `updatedAt`. Authors contain `id`, `name`, `username` and optional `avatar`, `role`. Replies contain `id`, `createdAt`, `author`, `content` and optional `updatedAt`. See the type definition for the exact interface; resolved anchors and thread status must agree.

### Terminology behavior

Studio's `/term` command and link dialog insert `snomed:` links and support link previews. SNOMED suggestion searches active concepts and descriptions with an active fully specified name; when several concepts match, select the intended concept using its fully specified name and ID. Auto Link analyzes the teaching body in one model call, verifies canonical names against active terminology, and merges the returned mappings into the `thaioml-snomed-links` container without rewriting teaching text or replacing existing mappings. Repeated canonical names share a lookup; unresolved terms and conflicting mappings for the same phrase are omitted. Use the **Synonyms and abbreviations** field to maintain aliases of the article's own concept. Prefer established abbreviations when a verified SNOMED link previews the full expansion; otherwise define them on first use. Review context-sensitive abbreviations before saving. The **Medical term links** panel allows an active author or editor to add a link for all eligible occurrences of an exact phrase, correct its target through terminology search, or remove it. Studio’s **Insert / Edit Link** button opens a shared dialog with **SNOMED CT** and **External link** tabs. New links open on **SNOMED CT** with the selected text filled in. Clear **Link all occurrences** to link only the selection or insert the concept at the cursor. Adding a mapping requires a selected SNOMED CT concept and does not silently overwrite an existing mapping for the phrase. New manual links and Auto Link suggestions default to ignoring case for ordinary words and phrases. Short Latin tokens (up to three characters) and terms with abbreviation-like capitalization default to matching case. Authors can change **Match case** for any mapping. Existing string mappings continue to match case. Case-insensitive mappings cannot overlap another mapping that differs only in capitalization; Auto Link retains existing scopes and uses case-sensitive variants when suggestions disagree on the concept. Use explicit links where a phrase has multiple meanings within the article. Alias and mapping changes participate in the medical review fingerprint.

```thaioml-snomed-links
{
  "Metformin": { "target": "372567009 | Metformin", "matchCase": false },
  "diabetes mellitus": "73211009 | Diabetes mellitus"
}
```

The Medical term links panel lists automatic mappings alongside explicit links from the current Markdown body in alphabetical order, with entries labeled All occurrences or Selected occurrences according to their scope. Repeated explicit links with the same label and concept ID appear once. Edit explicit links directly in the article; listing them does not create automatic mappings or modify stored metadata.

Studio displays eligible automatic mappings in the rich-text article and marker note editors as temporary inline link decorations using the same phrase matcher as publication. Hovering a mapped phrase shows its saved concept label or ID and provides a link to the existing Studio concept route. Correcting or removing a mapping from the article editor's hover menu affects every eligible occurrence. Decorations update as the text or mappings change and need no terminology requests or Markdown edits. Raw Markdown mode continues to display the original body.

At build time, both `snomed_id` and legacy `id` identify article destinations. Explicit `snomed:ID` links (including legacy `snomed://ID` and reference-style links) and mapped phrases become relative article links, or `/stub/{id}` when no article exists. Automatic phrase matching respects each mapping’s case setting, keeps the original visible text, and excludes existing links, headings, code, and generated citations/references; self-concept mappings are omitted. Duplicate article concept IDs and invalid mappings fail the build.

Terminology suggestions use the imported SNOMED CT RF2 database as the authority for active concepts and descriptions. When local terminology is unavailable, lookup fails rather than selecting an unverified external result. Rebuild the private editorial index to version 4 before deploying synonym search.

In Studio, opening a SNOMED link resolves its exact concept ID against the current private editorial index and opens an accessible draft when one exists. Otherwise it opens the published article or its public stub, if available. The private index lists concept IDs per shard so normal lookups read only the relevant metadata. Draft access remains subject to the same editorial permissions as opening a draft directly.

A build-generated terminology index supplies stub content from Git metadata with the saved concept label, an article-pending notice, and referring library pages. Editorial drafts are excluded. Stubs are excluded from search-engine indexing; unknown IDs return 404. Publishing an article updates destinations on the next build, and previously shared stub URLs redirect to the article. No model, backend or database call is needed during publishing or reading.

Studio's **Redirects** editor stores article URL redirects and SNOMED navigation aliases in `redirects.json` at the root of the private editorial repository. A destination can include a section fragment such as `71854001#ascending-colon`. Public redirects activate after deployment when the destination article is published. Studio uses the deployed SNOMED mappings to look up accessible drafts. Aliases preserve the stored concepts and visible link wording. Before the first save, Studio loads the existing built-in rules.

SNOMED aliases can store `fromTerm` and `toTerm` alongside `from` and `to`. Studio requires both terms when adding or editing an alias and displays the saved terms directly. Editors can enter terms manually or look up missing terms before saving. Older aliases without terms still load and resolve. The destination term describes the base concept ID even when the destination links to a specific heading.

Published article links in rendered library documents display the target article's saved abstract and title on hover or keyboard focus. Existing destinations under `/articles/` with a nonempty abstract are eligible for abstract previews. A resolved SNOMED link whose visible wording differs from its saved concept label also previews that label (including abbreviation expansions and stubs without abstracts); the link text and destination stay unchanged. Mapped phrases use their saved target labels, and explicit links use the terminology index. Unlinked abbreviations still need definitions in prose; no expansion is inferred from a global abbreviation dictionary. Numbered citation anchors preview the corresponding full reference text while retaining their bibliography links. Previews use the active ThaiOML palette and plain text; no network request or generated summary is needed at hover time.

### Current rendering boundaries

Stored syntax does not guarantee identical Studio and public presentation. The current public page supplies no custom Mermaid or GitHub-alert component: Mermaid remains code, exam alerts remain blockquotes; terminology links are resolved by the build plugin. Studio supports managed Markdown images but does not provide dedicated Mermaid editing. Check round-trip preservation before editing Mermaid blocks in Studio. Inline highlights and text colors use the same theme palette in public articles, Studio Preview and the rich-text editor. The public and preview renderers reconstruct supported formatting from the color attributes; arbitrary HTML and editorial comment wrappers are discarded. Plain `<br>` tags within table cells are converted to Markdown line breaks in both public articles and Studio Preview. These limitations must be updated when support changes.

Studio's read-only Preview mode renders the current unsaved teaching body using the publication citation and terminology plugins, the deployed terminology index, and library article styling. Private images use the authenticated media route. The preview does not execute raw HTML or MDX, and returning to the rich-text or Markdown editor preserves its existing state. Publication-specific credits, version information, and page navigation are omitted.

## References and citations

```thaioml-references
[
  {
    "id": "guideline",
    "text": "Complete author-entered Vancouver reference.",
    "url": "https://example.org/guideline"
  }
]
```

- IDs are unique and case-sensitive, matching `[A-Za-z0-9][A-Za-z0-9_-]*`. Keep them stable. `text` is nonempty plain text; Markdown/HTML inside it is displayed literally. Optional `url` must be absolute HTTP(S); DOI links use `https://doi.org/{doi}`. Metadata lookup and automatic Vancouver formatting are not provided.
- Cite one source with `[@guideline]` or several with `[@first; @second]`. Duplicate keys within a group are removed, preserving order. Numbers follow first citation or treatment mark; repeats reuse their number. Each rendered group displays its assigned numbers in ascending order. Uncited sources follow container order, and all references are published.
- Public rendering adds superscript citation links and a `References` ordered list. An external-link icon follows each reference with a source URL. A cited reference starts with a caret that links to its single occurrence or precedes superscript lettered links for multiple occurrences. Do not maintain a second bibliography in the body.
- Escaped syntax (`\[@literal]`), code, existing Markdown links/destinations, image alt text and ordinary HTML attributes are excluded from citation recognition. The reserved treatment mark's explicit reference IDs are validated and numbered as evidence.
- Studio's **References** tab adds/edits sources and inserts selected sources at the saved editor selection. Click or keyboard-activate a citation to edit its group. Remove all uses before deleting a source.
- Invalid records, duplicate IDs, unsafe URLs and unresolved citation keys block Studio saves, GitHub writes and static compilation. Invalid data remains available for correction. Implementation: [shared citation rules](../webapp/src/lib/citations.ts).

## Example and maintenance checks

[Diabetes mellitus](examples/diabetes-mellitus.md) demonstrates metadata, all six clinical sections, highlights, text colors, open/resolved comments with a reply, manual/generated/internal/external links, an original image, Mermaid, an NL alert, single/grouped/repeated citations and an uncited source. Editorial identities are fictional and the status remains `drafting`; assignments are populated solely to demonstrate the format, with empty completed review arrays and history and no medical review date. This internal example is excluded from public article indexing. Its SVG is original and follows the repository's public-content license.

When changing the format, update this specification and the example together; validate YAML, reference IDs and comment anchors, then check Studio serialization and public compilation separately. Content-loader changes also require a production build. Preserve unsupported blocks and report rendering limitations instead of claiming full support.
