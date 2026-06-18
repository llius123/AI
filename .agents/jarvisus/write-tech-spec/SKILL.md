---
name: write-tech-spec
description: Use when the user asks for a technical spec (TECH.md, implementation plan, or architecture design) for a feature, especially when changes span multiple modules, involve tradeoffs, or need explicit validation and execution sequencing.
---

# write-tech-spec

Write a `TECH.md` spec for a significant feature in a product-agnostic way.

## Overview

The tech spec translates product intent into an implementation plan that fits the existing codebase, documents architectural decisions, and makes execution/review predictable.

A good `TECH.md` should answer, concretely:

- What parts of the codebase will change.
- What new types, APIs, state, and boundaries are introduced.
- How behavior will be verified against product requirements.
- What can run in parallel vs what must be sequential.

If a `PRODUCT.md` exists, anchor the technical plan to it. If not, still write the plan so scope, risks, and validation are explicit.

## Spec location and naming

Default to `specs/<id>/TECH.md` unless the repository already has a different convention.

Use `<id>` as one of:

- an issue-tracker key (e.g. `APP-1234`, `PROJ-99`)
- a short kebab-case feature name (e.g. `vertical-tabs-hover-sidecar`)

If a sibling `PRODUCT.md` exists, use the same `<id>` directory. If `specs/` is used, keep direct children consistently id-named (avoid engineer-named folders).

Issue references are optional. If no issue key exists, ask for a feature name as directory id. Only create tickets when the user explicitly asks.

## When to use

Use this skill when implementation has one or more of these properties:

- Multiple modules or services will change.
- There are meaningful architectural tradeoffs.
- Validation strategy is non-trivial.
- Sequencing/parallelization impacts delivery.

For very small, obvious, single-file changes, a formal tech spec is often unnecessary.

## Research before writing

Before drafting:

1. Read `PRODUCT.md` (if available).
2. Inspect relevant code directly (files, types, data flow, boundaries).
3. Identify where behavior maps to implementation.

Do not guess architecture when code can be inspected.

When referencing code, prefer commit-pinned references so readers can inspect the exact snapshot you analyzed.

- Capture current commit SHA (for example, `git rev-parse HEAD`).
- Include path + line ranges in the spec.
- If your code host supports permalinks, link to commit-pinned URLs (`blob/<sha>/...#Lx-Ly` or equivalent).

## Structure

Required sections:

1. **Context** — What is being built, how the current system works in this area, and which files/types are most relevant.
2. **Proposed changes** — Concrete implementation plan: modules touched, new/changed types/APIs/state, data flow, ownership boundaries, and tradeoffs.
3. **Testing and validation** — How the implementation will be verified. Reference `PRODUCT.md` behavior invariants directly (when available), mapping each important invariant to tests or validation steps.
4. **Parallelization** — Evaluate whether parallel sub-agents meaningfully reduce wall-clock time or isolate risk. Include only when delegation tooling is available.

For **Parallelization**, when included, specify for each proposed agent:

- Name/role and owned subtask.
- Execution mode (`local`/`remote`, or equivalent in your tooling).
- Working directory/worktree/branch strategy to avoid collisions.
- File/service ownership boundaries.
- Merge/sync strategy and validation ownership.

Clearly distinguish what is parallelizable vs sequential. If dependencies are non-trivial, add a short Mermaid flow (`graph TD` or `flowchart LR`).

Optional sections — include only when they add signal. Omit empty headings.

- **End-to-end flow** — when cross-layer trace adds clarity.
- **Diagram** — when visuals explain faster than prose.
- **Risks and mitigations** — when there are real failure/rollout hazards.
- **Follow-ups** — when intentionally deferred work should be explicit.

## Length heuristic

Right-size the spec to the feature:

- Single-file, obvious change: skip tech spec or keep under ~40 lines.
- Multi-module change with ambiguity: typically ~80–150 lines.
- Large cross-cutting or novel architecture change: longer is fine when each section adds value.

If Context and Proposed changes repeat each other, collapse them.

## Writing guidance

- Ground decisions in actual codebase patterns.
- Prefer concrete implementation guidance over generic architecture wording.
- Explain why this design fits this repository.
- Reference `PRODUCT.md` for behavior; avoid duplicating product prose.
- Keep section boundaries clear: product behavior in `PRODUCT.md`, implementation detail in `TECH.md`.
- Remove boilerplate.

## Keep the spec current

Specs can ship in the same PR/branch/change set as implementation. Update `TECH.md` in the same change whenever architecture, sequencing, risk assumptions, or validation strategy changes.

For large efforts, you may optionally maintain `DECISIONS.md` for notable decisions made during implementation.

## Related Skills

- `implement-specs`
- `write-product-spec`
- `spec-driven-development`
