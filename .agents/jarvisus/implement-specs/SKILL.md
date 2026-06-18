---
name: implement-specs
description: Use when implementing an approved feature from PRODUCT.md and TECH.md, keeping specs and code synchronized as implementation evolves.
---

# implement-specs

Implement an approved feature from `PRODUCT.md` and `TECH.md`.

## Overview

Use this skill after specs are approved. The goal is to implement what the specs describe while keeping checked-in specs and code aligned as real implementation decisions happen.

Default spec layout (unless repo convention says otherwise):

- `specs/<id>/PRODUCT.md`
- `specs/<id>/TECH.md`

In many teams, specs and implementation can land in the same PR/branch/change set.

## Prerequisites

Before implementation starts:

- Confirm `PRODUCT.md` exists.
- Confirm `TECH.md` exists when the feature warranted one.
- Confirm specs are approved enough to begin building.

## Workflow

### 1) Read approved specs first

Treat:

- `PRODUCT.md` as source of truth for user-visible behavior.
- `TECH.md` as source of truth for architecture, sequencing, and implementation shape.

Understand behavior, constraints, risks, and validation goals before writing code.

### 2) Optionally offer implementation aids for large work

For long-running or complex features, optionally offer:

- `PROJECT_LOG.md` to track checkpoints, explored paths, and current state.
- `DECISIONS.md` to record notable product/technical decisions.

These are optional aids, not mandatory deliverables.

### 3) Implement against the specs

Break work into concrete steps and implement against approved specs.

During implementation:

- Keep behavior aligned with `PRODUCT.md`.
- Keep architecture/sequencing aligned with `TECH.md`.
- Add/update tests and validation artifacts as code lands.

### 4) Update specs when reality changes

If implementation reveals better decisions, update checked-in specs immediately instead of leaving them stale.

In particular:

- Update `PRODUCT.md` when behavior, UX details, invariants, or scope change.
- Update `TECH.md` when architecture, sequencing, boundaries, risks, or validation strategy change.
- Keep spec updates in the same change set as related code when practical.

The merged state should describe what actually ships.

### 5) Verify against current specs

Before marking complete, verify code matches the current specs.

Prefer:

- unit and regression tests for critical behavior
- integration/e2e validation for key user flows
- screenshots/videos/walkthroughs when useful for UI-heavy changes

## Best practices

- Keep specs and code synchronized throughout implementation.
- Update spec text as soon as decisions change (don’t defer cleanup to the end).
- Keep optional tracking docs lean and only when they add value.
- Ensure final review reflects one coherent feature narrative (specs + code + validation).

## Related Skills

- `spec-driven-development`
- `write-product-spec`
- `write-tech-spec`
