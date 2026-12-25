---
title: Practice score
content_type: calculator
review_status: drafting
ai_assistance: ai_drafted
abstract: Calculate a percentage for a ten-question practice quiz.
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
---

## When to use it

Use this teaching example for a ten-question quiz with equally weighted questions. Partial credit is allowed.

## Calculation

Divide the total credit by ten and multiply by 100. Seven correct answers give 70%.

## Interpretation and limitations

The result is the percentage of available credit, rounded to the nearest whole percent. It does not establish a passing grade.
