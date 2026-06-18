---
name: spec-driven-development
description: Use when running a spec-first workflow for significant features, ensuring PRODUCT.md and TECH.md are created only when they add value, and kept synchronized with implementation.
---

# spec-driven-development

Drive a spec-first workflow for substantial features in a product-agnostic way.

## Overview

Use this skill when written specs will materially improve clarity, implementation quality, or review speed.

Be pragmatic: not every change needs specs.

## Spec conventions

Default structure (unless the repository already defines another):

- `specs/<id>/PRODUCT.md`
- `specs/<id>/TECH.md`

Where `<id>` is typically an issue key or a short kebab-case feature name.

If a sibling spec already exists, reuse its `<id>`.

## When specs are required

Strongly prefer specs when one or more apply:

- Product or architectural ambiguity.
- Cross-module or cross-service changes.
- Risky behavior changes where regressions are expensive.
- Work that will be executed by agents and benefits from precise inputs.

Specs are often unnecessary for:

- Small, local bug fixes.
- Straightforward refactors with no behavior change.
- Narrow UI tweaks with little ambiguity.

For UI-heavy work, `PRODUCT.md` is usually more important than `TECH.md`.

## Workflow

### 1) Decide if specs are worth it

Estimate size, ambiguity, and risk. If specs won’t meaningfully improve execution/review, skip them and prioritize direct implementation + verification.

### 2) Write `PRODUCT.md` first (when needed)

Before implementation, capture desired behavior from the consumer/user perspective.

Use `write-product-spec` to define:

- user-visible behavior
- invariants and edge cases
- scope boundaries
- open questions

If visual/interaction design exists, include mock/prototype links. If not, note that explicitly when relevant.

### 3) Write `TECH.md` when warranted

Use `write-tech-spec` when implementation has architectural depth, tradeoffs, or non-trivial validation/sequencing.

Prefer `TECH.md` when:

- multiple modules/subsystems are involved
- ownership boundaries may change
- reviewers need an implementation plan before code
- parallelization strategy matters

### 4) Implement from approved specs

After specs are approved, implement against them and keep code/spec changes synchronized in the same change set whenever practical.

Optional companion docs for large efforts:

- `PROJECT_LOG.md` — checkpoints and explored paths
- `DECISIONS.md` — notable decisions and rationale

### 5) Keep specs current during implementation

If implementation diverges from plan, update specs immediately.

Update `PRODUCT.md` when behavior/invariants/scope change.

Update `TECH.md` when architecture, module boundaries, sequencing, risks, or validation strategy change.

### 6) Verify behavior against specs

Before closing work, ensure validation maps to spec intent:

- unit and integration tests for critical behavior
- regression coverage for risky areas
- screenshots/videos/walkthroughs when useful for UI-heavy changes

## Best practices

- Prefer pragmatism over ceremony.
- Keep `PRODUCT.md` behavior-focused and implementation-light.
- Keep `TECH.md` implementation-focused and codebase-grounded.
- Avoid duplicating the same content across both specs.
- Keep checked-in specs aligned with what actually ships.

## Related Skills

- `write-product-spec`
- `write-tech-spec`
- `implement-specs`
- `grill-me`
