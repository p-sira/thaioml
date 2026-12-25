---
title: Author Guideline
---

# Author Guideline

Authors (Contributors) are the primary creators of content on ThaiOML.

- **Content Focus:** Articles must cater to medical students in Thailand. Prioritize locally relevant diseases, clinical practice, and Thai guidelines where supported by evidence; avoid unsupported claims about local prevalence or practice.
- **Writing Style:** Follow the recommended style below, using concise bullets, meaningful headings, comparison tables where appropriate, and selective emphasis. Include high-yield facts specifically for the Thai National Licensing Exam (NL).
- **Language:** Write the core content in English. Thai is permitted specifically for mnemonics. Thai is also allowed in parentheses for highly region-specific terms.
- **Formatting & Visuals:** All content is written in Markdown. Integrate clinical images and `mermaid` flowcharts directly within the relevant bullet points rather than in separate figure sections. Use the Studio image display presets: Medium by default, Small for localized findings, Large for detailed images, and Full width for complex or multipanel figures. Provide descriptive alternative text, a clinically meaningful caption, creator, source and specific license or documented permission. Record modifications where applicable. Readers can enlarge images and access credits by clicking them; printed articles include the credits. Keep essential teaching and interpretation in the caption or article body.
- **Metadata:** Complete the article metadata in ThaiOML Studio. Use **Specialties** to choose the relevant editorial divisions and sections.
- **Abbreviations:** Use established clinical abbreviations where they improve readability. A verified SNOMED link that previews the full expansion can replace an inline definition; otherwise define the abbreviation on first use. Add established abbreviations and alternative names of the article's own concept under **Synonyms and abbreviations** so readers can find the article. Shared abbreviations may belong to more than one concept; select the intended SNOMED CT concept by its full name. Review the **Match case** setting for abbreviations under **Medical term links**. Correct or remove ambiguous mappings and use selected-occurrence links when the same abbreviation has different meanings within an article.
- **Author Credit:** Credit contributors who create or substantially revise the article as authors. Authorship is cumulative across revisions. Routine formatting, proofreading, or review alone does not establish authorship. Authors may also serve as editors, but cannot independently review their own article.
- **Public Attribution:** Published author credits identify contributors by name and link to their public profiles. Review your [profile settings](/settings#/profile) and the [Privacy Policy](/privacy-policy) before contributing.
- **Editorial Workflow:** We operate on a multi-stage editorial workflow:
  1. **Pitch:** Create a pitch in Studio with a title and a short abstract. The proposer can edit these details until an editor accepts the pitch and assigns an active author.
  2. **Drafting:** The active author selects **Start drafting** and can edit the article, references, terminology links, and images. After an editor adds author credit, complete the AI declaration and select **Submit for review** to save and submit the draft.
  3. **Review:** The submitted content is read-only. You can reply to inline comments. If a reviewer or editor requests changes, the draft returns to you with the discussion available in Studio.
  4. **Editorial check:** A completed student or qualified review, or approval by an editor, moves the article to **Ready for editorial check**. An editor can publish it or return it for revisions. Substantive changes require renewed approval, and prior confirmations remain in the history.
- **AI Assistance & Authorship:** IOW and other AI tools may generate complete drafts. In Studio, select **AI declaration** to describe AI's cumulative contribution: no substantive AI assistance, AI assistance, AI contributed to drafting or synthesis, or AI generated the entire initial draft. Complete the declaration before submission for review; do not select no assistance when its use is unknown. Keep AI-generated drafts at `review_status: drafting` with human authorship unassigned until a contributor verifies the content, makes any needed revisions, and accepts responsibility. Credit that contributor as an author before submission for review. Published disclosures appear alongside human contributor credits. AI tools cannot receive human author or reviewer credit. An autonomous Version 0 release credits thaiomlbot in the AI disclosure and states that the release received no human verification or medical review. The normal authorship, approval, and publication requirements apply to the human publication workflow.
- **Licensing & Copyright:** By submitting an article, you agree to the [ThaiOML Contributor License Agreement (CLA)](/guidelines/license-and-cla) in the studio. You retain the copyright to your original work, but you grant the ThaiOML Project (and its legal successors or assignees) an irrevocable, non-exclusive right to distribute, modify, and sublicense your contribution (including for commercial use at our discretion). All public content is published under the **CC-BY-NC 4.0** license.

## Calculators

Start a pitch in Studio, choose **Calculator** under **Metadata → Content type**, and summarize the intended use, population and source in the abstract. Follow the usual article workflow. In Drafting, open **Markdown → Advanced Markdown**, keep the existing metadata including `content_type: calculator`, and add a definition like this teaching example. Select **Apply metadata**, then try it in **Preview**.

```yaml
calculator:
  inputs:
    - { id: correct, label: Correct answers, unit: questions, min: 0, max: 10 }
  formula: correct / 10 * 100
  result: Score
  unit: '%'
  decimals: 0
  examples:
    - { values: { correct: 7 }, expected: 70 }
    - { values: { correct: 0 }, expected: 0 }
    - { values: { correct: 10 }, expected: 100 }
```

- Give each input a unique lowercase ID, a clear label, a unit and inclusive limits. For a scored choice, replace the unit and limits with a list such as `options: [{ label: Absent, value: 0 }, { label: Present, value: 1 }]`.
- Use each input ID in the formula. Use decimal numbers, parentheses and `+`, `-`, `*` or `/`. Give the result a label, an optional unit and a display precision of 0–6 decimal places.
- Set `integer: true` for whole numbers. For a calendar date, replace the unit and limits with `type: date`. Use quoted dates such as `'2024-02-29'` in examples. Subtract dates to count elapsed days or add days to a date.
- For date results, replace decimals and unit with `format: date`. For completed weeks and remaining days, use `format: weeks_days` and set `maxDays` to the largest supported interval. For example, 279 days displays as `39w 6d`.
- Provide at least one independently calculated example with all inputs and the expected displayed result. Include boundary cases and check every scored choice. Use fictional values.
- In the Markdown body, explain **when to use it**, exclusions, input measurement and units, the equation or point table, a worked example, and **interpretation and limitations**. Cite the original method, version and relevant validation studies using the References panel. Explain whether thresholds use rounded or unrounded values.
- Before confirming a review, compare the equation, units, limits and scoring against the cited version. Recalculate examples independently and test the saved Preview near each threshold.

## Recommended Content Style

Write information-dense but skimable teaching notes for medical students in direct American English. Combine repeated facts and remove filler while retaining mechanisms, examples, exceptions, uncertainty, and evidence. Organize content by clinical meaning.

### Structure and language

- Set the article title in Studio or YAML `title`. Begin teaching sections at heading level 2 (`##`); the title is displayed automatically.

- Use the standard disease headings: Introduction, Pathophysiology, Presentation, Evaluation, Treatment, and Complications. Keep distinct clinical sections separate, especially Evaluation and Treatment. For other topics, choose headings that follow their teaching structure and omit empty sections.
- Default to natural, concise fragments for definitions, findings, investigations, indications, and actions when the heading or parent bullet already supplies the subject and scope. Omit repeated disease names, obvious subjects, unnecessary linking verbs, generic introductions, and reminders.
- Retain complete sentences when they best explain a mechanism, relationship, exception, or uncertainty. Preserve meaningful qualifiers and avoid ambiguous or telegraphic fragments.
- Use short, specific group labels (e.g., Indications, Mechanism, Monitoring, Expected effect). Within long sections, use third-level headings for distinct clinical subjects when helpful.
- Give each bullet one finding, explanation, or decision. Put parallel indications, actions, values, or stages on separate lines. Lead with the distinguishing fact or clinical action, followed by its reason or qualification. Normally use one level of child bullets, with another only for genuine subdivisions.
- Review bullets longer than about 40 words and consecutive long bullets for opportunities to split by meaning. Retain longer coherent explanations where necessary, keeping qualifiers attached to the correct facts.
- Integrate clinical reasoning: explain why a mechanism causes a finding, why an investigation distinguishes diagnoses, or why a treatment is chosen. Keep mechanisms with their clinical implications where appropriate.
- State supported limitations where they affect interpretation. Combine shared caveats and omit generic reminders, source-by-source narration, editorial commentary, and recaps that add no teaching information.

### Anatomy articles

Follow the [Anatomy Article Guideline](/guidelines/anatomy-article-guideline) for structure-specific sections, depth, and subdivision coverage.

### Emphasis and tables

- Reserve bold for a small number of high-value scan anchors, such as distinctive terms, critical findings, and decisions. Headings and group labels already provide visual anchors; ordinary child bullets and most numbers need no additional emphasis.
- Avoid bolding generic labels, consecutive phrases, every value, long phrases, entire sentences, or paragraphs. The emphasized text alone should direct readers to the most important content.
- Use tables for genuinely comparable items, such as differential diagnoses, diagnostic criteria, classifications, and management by indication. Use bullets for sequences and causal explanations.
- For decision rules with multiple thresholds and corresponding actions, prefer a compact table or nested list. Use short, parallel cells with separate columns or rows for distinct comparison dimensions.
- Place worked examples and shared qualifications outside the table, keeping their relationship to the table clear. Preserve all relevant qualifications and citations. Avoid repeating the table's contents in the surrounding text.

### Evidence details

Keep the main teaching text focused on clinically meaningful findings, their magnitude when relevant, and their interpretation. Diagnostic cutoffs, urgent treatment doses and timing, actionable risks, calculations, critical monitoring intervals, and other values needed to apply the teaching must remain in the main text with their applicable scope. Routine administration details may use the treatment-details mark described below. For statistics and evidence-based medicine topics, also retain the statistical information necessary to understand the concept in the main text.

Preserve supporting study-level numerical and methodological details (effect estimates, confidence intervals, p-values, sample sizes, and heterogeneity) in a local evidence group when they are not necessary to follow the main teaching.

- Use an ordinary Markdown top-level list item containing only `**Evidence details**`, followed by indented child bullets. Place it immediately after the relevant teaching within the same section.
- Use separate evidence groups for distinct findings when needed to keep the relationship between a finding and its evidence clear.
- Identify the outcome, study or population, effect measure, adjustment status, and uncertainty as applicable. Preserve exact values and retain uncertainty and qualifiers that materially change interpretation in the main text.
- Evidence groups are part of the article's public teaching content and require citations. Do not rely on citations alone to preserve numerical details or hide essential clinical decisions in these groups.

### Information, mnemonic and treatment markers

Use **Insert / edit information marker** in Studio for a short note, such as background, a clarification, or an explanation of how local policies can vary. In Markdown, use `<span data-article-info="information" data-info-text="Explanation.">i</span>`.

Use **Insert / edit mnemonic** for a memory aid. Readers select the lightning bolt to see it. In Markdown, use `<span data-article-info="mnemonic" data-info-text="Memory aid.">⚡</span>`.

Use **Insert / edit treatment marker** for concise administration notes. Readers select the pill icon to see the note. In Markdown, use `<span data-article-info="treatment" data-info-text="Administration details.">💊</span>`.

Select any existing marker in the rich-text editor to edit its note. All three use the same toolbar for bold, italic, SNOMED links and citations. Citations are optional and use sources already listed in the article. Keep clinical decisions, essential thresholds, doses and instructions in the main text.

### Treatment details

Name each drug explicitly, in the order: drug, dose, route, meal timing, time of day, frequency, duration (e.g., omeprazole 20 mg PO AC AM once daily for 4–8 weeks; take 30–60 minutes before breakfast). Include only timing and other instructions supported by authoritative guidance for the relevant population. Include preparation or routine monitoring when useful. Put each separately administered drug on its own line, keep fixed-dose products together, and label alternatives or sequences clearly. Distinguish Thai recommendations from international guidance when they differ. Keep treatment selection, indications, critical thresholds, urgent treatment instructions, contraindications and essential safety precautions visible in the main text, even if repeated in the annotation. Specify population and regimen context; do not imply a universal dose or add dosing indiscriminately. The printed article includes these details.

Use familiar medication-order shorthand (PO, IV, IM, AC, PC, AM, PM, HS, BID, TID, QID, PRN) where its meaning is unambiguous and permitted by local policy. Link abbreviations to their verified terminology concepts with case-sensitive mappings. Write **once daily** or **daily** in full; never use OD or QD for this frequency. Retain exact hourly intervals, meal timing, and PRN limits. Specify evening when PM would be too broad. Do not substitute HS for an instruction that specifies the evening rather than bedtime, or PC for administration with food. Write terms in full when ambiguity or local prescribing policy requires it.

In Markdown mode, add `data-note-format="markdown"` after `data-info-text` to enable formatting. Encode line breaks as `&#10;` and escape HTML attribute characters.

### Examples

The following examples illustrate sentence-level concision when the topic and section already establish the subject.

| Unnecessarily verbose                                                                                                            | Preferred teaching notes                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Congenital red-green deficiency causes lifelong difficulty discriminating certain red, green, yellow, and related shades.        | Lifelong difficulty discriminating certain red, green, yellow, and related shades                              |
| Severity ranges from subtle color differences to major confusion between hues; mild cases may go unnoticed because people adapt. | Subtle color-discrimination difficulty to major hue confusion; mild cases may go unnoticed through adaptation. |
| Anomaloscope: compare and match colored light mixtures to characterize color discrimination.                                     | Anomaloscope: colored-light matching to characterize color discrimination                                      |
| Conventional pedigrees use filled symbols for affected people, open symbols for unaffected people, and an arrow for the proband. | Pedigree symbols: filled = affected; open = unaffected; arrow = proband                                        |

The following abbreviated Markdown excerpts illustrate short group labels, separate indications and effects, clinical reasoning, compact comparisons, and separate evidence details. Citation IDs are placeholders for illustration; use verified references in actual articles. These excerpts demonstrate layout and do not establish the required clinical scope or local treatment protocols.

```markdown
## Treatment

### Exchange transfusion

- Indications:
  - TSB reaches the exchange-transfusion threshold. [@guideline]
  - Severe acute bilirubin encephalopathy. [@guideline]
- Mechanism: removes antibody-coated erythrocytes, circulating maternal antibodies, and bilirubin. [@hemolysis]
- Double-volume exchange:

|                 |      Term |                  Preterm |
| --------------- | --------: | -----------------------: |
| Blood volume    |  80 mL/kg | 100 mL/kg [@transfusion] |
| Exchange volume | 160 mL/kg | 200 mL/kg [@transfusion] |

- Example: 3-kg term infant → approximately 480 mL. [@transfusion]
- Expected effect:
  - Replacement of 80–90% of circulating erythrocytes. [@transfusion]
  - Transient bilirubin reduction of approximately 50%; rebound possible. [@transfusion]
- Blood product: crossmatched washed packed red cells with thawed adult fresh-frozen plasma; target hematocrit approximately 40%. [@guideline]
- Perform according to specialist neonatal and transfusion protocols. [@transfusion]
```

```markdown
## Pathophysiology

- The paired Müllerian ducts normally fuse to form the uterus and cervix, followed by resorption of the intervening septum.
  - Incomplete fusion → bicornuate uterus.
  - Incomplete septal resorption → septate uterus. [@classification]

| Feature                 | Bicornuate uterus                            | Septate uterus                                         |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------ |
| External fundal contour | Deep indentation                             | Relatively preserved                                   |
| ASRM 2021 criteria      | External indentation >1 cm [@classification] | Internal septum >1 cm and angle <90° [@classification] |

## Evaluation

- Assess both the **endometrial cavity and external fundal contour** to distinguish bicornuate from septate uterus. [@imaging]
  - **3D transvaginal ultrasonography:** preferred first-line investigation, with or without saline infusion. [@imaging]
  - MRI: complex or equivocal anatomy. [@imaging]
  - Hysterosalpingography and hysteroscopy: cannot reliably distinguish the two anomalies alone because they inadequately demonstrate the external fundal contour. [@imaging]

## Complications

- Increased odds of miscarriage, preterm delivery, fetal malpresentation, and fetal growth restriction or small-for-gestational-age birth. These observational associations cannot directly estimate individual absolute risk. [@outcomes]
- **Evidence details**
  - 2024 observational meta-analysis: miscarriage in any trimester, OR 2.09 (95% CI 1.47–2.97; six studies). [@outcomes]
  - Preterm delivery: adjusted OR 4.90 (95% CI 3.93–6.13; seven studies). [@outcomes]
  - Malpresentation: OR 17.96 (95% CI 12.19–26.47; three studies). [@outcomes]
  - Fetal growth restriction/SGA: OR 2.75 (95% CI 1.96–3.86; four studies). [@outcomes]
```

## Author certificates

See the [Certificate Guideline](/guidelines/certificate-guideline) for published authorship awards and certificate verification.
