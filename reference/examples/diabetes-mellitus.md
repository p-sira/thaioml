---
# For an interactive calculation, see calculator.md in this directory.
title: Diabetes mellitus — content-format example
snomed_id: '73211009'
snomed_fsn: Diabetes mellitus (disorder)
type: disorder
parents: []
synonyms:
  - DM
  - โรคเบาหวาน
tags:
  - example
  - diagnosis
  - glycemic-control
editorial_division:
  - Medicine
editorial_section:
  - Medicine / Endocrinology and Metabolism
review_status: drafting
ai_assistance: unknown # Use ai_generated when AI produced the entire initial draft.
abstract: >-
  Internal format example: diagnosis, insulin physiology and complication
  prevention. Editorial identities are fictional; clinical review is pending.
active_author: user_ExampleAuthor
assigned_editor: user_ExampleEditor
authors:
  - user_ExampleAuthor
# The publishing editor would confirm an assessment such as:
# author_contribution:
#   weight: 2
#   rationale: Covers disease mechanisms, evaluation, management, and complications.
editors:
  - user_ExampleEditor
assigned_student_reviewers:
  - user_ExampleStudent
assigned_reviewers:
  - user_ExampleReviewer
contributor_names:
  user_ExampleAuthor: Example Author
  user_ExampleEditor: Example Editor
  user_ExampleStudent: Example Student Reviewer
  user_ExampleReviewer: Example Reviewer
student_reviewers: []
reviewers: []
review_history: []
# A completed qualified review records verified credentials in its review history entry.
# Studio derives reviewer_qualifications when those credentials apply to the current revision.
comments:
  - id: comment_example_open
    createdAt: '2026-10-11T12:00:00Z'
    author:
      id: example-reviewer
      name: Example Reviewer
      username: example-reviewer
      role: reviewer
    content: >-
      Example review thread: check HbA1c limitations against the cited source
      before clinical approval.
    highlightedText: HbA1c may be unreliable
    status: open
    resolvedBy: null
    resolvedAt: null
    replies:
      - id: reply_example
        createdAt: '2026-10-11T12:05:00Z'
        author:
          id: example-author
          name: Example Author
          username: example-author
          role: author
        content: 'Example reply: the plasma-glucose alternative is included below.'
  - id: comment_example_resolved
    createdAt: '2026-10-11T12:00:00Z'
    author:
      id: example-editor
      name: Example Editor
      username: example-editor
      role: editor
    content: >-
      Example formatting thread: retain the Thai mnemonic inside the relevant
      bullet.
    highlightedText: ตา–ไต–ประสาท
    status: resolved
    resolvedBy:
      id: example-author
      name: Example Author
      username: example-author
      role: author
    resolvedAt: '2026-10-11T12:10:00Z'
    replies: []
---

## Introduction

- Diabetes mellitus (**DM**) causes **persistent hyperglycemia** through inadequate insulin secretion, impaired insulin action, or both. [@niddk-overview]
  - Review the existing [library article](/articles/diabetes-mellitus) alongside this draft example.
    - In the published view, each parent bullet with children can be expanded or collapsed independently.

## Pathophysiology

- **Type 1:** Immune-mediated β-cell destruction causes severe insulin deficiency; **insulin replacement is essential**. [@niddk-overview]
- **Type 2:** **Insulin resistance** and insufficient compensatory secretion raise plasma glucose. [@niddk-overview]
  - ![Simplified pathway from pancreatic insulin secretion to cellular glucose uptake](./insulin-action.svg)
  - *Original schematic; receptor signaling and tissue-specific effects are omitted.*
  <!-- A Studio-managed raster would use ![Descriptive alt text](/api/media/diabetes-mellitus/SHA256.png#size=large "Caption; Creator: Author; Source: Original work; License: CC BY 4.0"). This internal example uses the local SVG above; the hash is a placeholder. -->

## Presentation

- Hyperglycemia may be **symptomatic or detected on testing**; clinical presentation alone does not establish the diagnosis. [@niddk-diagnosis]
  - Consider the differential and confirm using **laboratory testing**, rather than a home glucose meter. [@niddk-diagnosis]

## Evaluation

Diagnostic thresholds for **nonpregnant adults**: [@niddk-diagnosis]

| Test type | Test | Diagnostic threshold | Context |
| --- | --- | ---: | --- |
| Plasma glucose | Fasting plasma glucose | **≥ 126 mg/dL** | Fasting<br>At least **8 hours** |
| ^^ | 2-hour oral glucose tolerance test | **≥ 200 mg/dL** | 2-hour result |
| ^^ | Random plasma glucose | **≥ 200 mg/dL** | Diabetes symptoms present |
| HbA1c | HbA1c | **≥ 6.5%** | See limitations below |

- Without unequivocal symptomatic hyperglycemia, obtain <mark data-highlight="emerald" class="theme-highlight theme-highlight-emerald">confirmatory testing</mark>.
- > [!IMPORTANT]
  > **High-Yield (NL):** Pair a diagnostic glucose result with its clinical context; **symptomatic random glucose ≥ 200 mg/dL** is the key immediate-diagnosis pattern. [@niddk-diagnosis]
- <mark data-comment-id="comment_example_open" class="comment-highlight">HbA1c may be unreliable</mark> with some hemoglobin variants or altered red-cell conditions; consider **plasma glucose testing** when results disagree. [@niddk-diagnosis]
- Diagnostic reasoning:
  ```mermaid
  flowchart TD
    A[Laboratory glucose assessment] --> B{Classic symptoms and random glucose >= 200 mg/dL?}
    B -->|Yes| C[Diagnose diabetes and assess severity]
    B -->|No| D[Assess fasting glucose, HbA1c or OGTT]
    D --> E{Diagnostic threshold reached?}
    E -->|Yes| F[Confirm with repeat or second abnormal test]
    E -->|No| G[Assess risk and arrange appropriate follow-up]
  ```

## Treatment

- Establish an **individualized care plan**: nutrition, physical activity, prescribed medicines and glucose monitoring. [@niddk-management]
  - **Type 1 requires insulin**; type 2 therapy depends on the patient's needs. [@niddk-overview; @niddk-management]
  - Consult the [Thai national diabetes guideline](https://dmthai.org/new/index.php/activities-and-news/news-pr/naewthang-wech-ptibati-sahrab-rokh-bea-hwan-2566-chbab-prabprung-kph-67) for local treatment pathways.
  - Review **Metformin**<span data-article-info="treatment" data-info-text="**Administration:** Individualize the [metformin](snomed:372567009) regimen to kidney function and tolerability.&#10;Consult the Thai guideline for dose adjustment and follow-up. [@thai-cpg-2023]" data-note-format="markdown">💊</span> eligibility and alternatives using that guideline; a terminology link is not a prescribing recommendation.
- Follow the **ABCs**: <span data-text-color="accent" class="theme-text theme-text-accent">A1c, blood pressure and cholesterol</span>, plus smoking cessation. <span data-article-info="mnemonic" data-info-text="**A** for A1c&#10;**B** for blood pressure&#10;**C** for cholesterol" data-note-format="markdown">⚡</span> [@niddk-management]
  - **HbA1c &lt; 7%** is a common goal; <span data-text-color="red" class="theme-text theme-text-red">individualize the target</span> according to patient circumstances. [@niddk-management]

## Complications

- Chronic hyperglycemia increases risk of **eye, kidney, nerve and cardiovascular disease**. [@niddk-management; @niddk-overview]
  - The major microvascular targets are the eyes, kidneys and nerves. <span data-article-info="information" data-info-text="Microvascular refers to small blood vessels.">i</span>
  - Thai mnemonic: <mark data-comment-id="comment_example_resolved" data-resolved="true" class="comment-highlight comment-highlight-resolved">ตา–ไต–ประสาท</mark> recalls the major microvascular targets.
  - Coordinate **glucose management, blood-pressure control, lipid management and complication surveillance**. [@niddk-management]

Examples of complication sites (headerless grid): [@niddk-overview]

| --- | --- |
| **Eyes** | **Kidneys** |
| **Nerves** | **Cardiovascular system** |

- Terminology review: [Diabetes mellitus](snomed:73211009) opens a concept preview in Studio and resolves to the library article at build time. DM is an alias of this article's concept and is defined on first use; the alias is searchable. Referenced concepts without articles, such as [Metformin](snomed:372567009), receive an article-pending stub without another AI pass. These authored links appear alongside automatic mappings in Studio's Medical term links panel. Other eligible occurrences of Metformin are displayed as mapped links in the rich-text editor; hovering allows correction or removal of the shared mapping. When linked wording differs from its saved concept label, the public link preview shows the label.

```thaioml-references
[
  {
    "id": "thai-cpg-2023",
    "text": "Diabetes Association of Thailand. Clinical practice guideline for diabetes 2023, updated February 2024 [Internet]. [cited 2026 Oct 11].",
    "url": "https://dmthai.org/new/index.php/activities-and-news/news-pr/naewthang-wech-ptibati-sahrab-rokh-bea-hwan-2566-chbab-prabprung-kph-67"
  },
  {
    "id": "niddk-overview",
    "text": "National Institute of Diabetes and Digestive and Kidney Diseases. What is diabetes? [Internet]. [cited 2026 Oct 11].",
    "url": "https://www.niddk.nih.gov/health-information/diabetes/overview/what-is-diabetes"
  },
  {
    "id": "niddk-diagnosis",
    "text": "National Institute of Diabetes and Digestive and Kidney Diseases. Diabetes tests & diagnosis [Internet]. [cited 2026 Oct 11].",
    "url": "https://www.niddk.nih.gov/health-information/diabetes/overview/tests-diagnosis"
  },
  {
    "id": "niddk-management",
    "text": "National Institute of Diabetes and Digestive and Kidney Diseases. Managing diabetes [Internet]. [cited 2026 Oct 11].",
    "url": "https://www.niddk.nih.gov/health-information/diabetes/overview/managing-diabetes"
  }
]
```

```thaioml-snomed-links
{
  "Diabetes mellitus": "73211009 | Diabetes mellitus",
  "Metformin": { "target": "372567009 | Metformin", "matchCase": false }
}
```
