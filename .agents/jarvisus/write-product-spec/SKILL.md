---
name: write-product-spec
description: Use when the user asks for a product spec (PRODUCT.md, behavior doc, or PRD) before implementation, especially when feature behavior, UX states, or edge cases are ambiguous and need explicit user-perspective invariants.
---

# write-product-spec

Write a `PRODUCT.md` spec for a significant feature in a product-agnostic way.

## Overview

The product spec should make desired behavior unambiguous enough that an agent can implement it correctly and avoid regressions. Describe the feature purely from the user's perspective — what the user sees, does, and experiences, and the invariants that must hold for them. Do not include implementation details (internal types, state layout, module boundaries, data flow, algorithms).

"User" is not limited to the end user of an app. It means whoever consumes the surface being designed:

- For UI / UX features: the human using the product.
- For a data model: the code that reads and writes that model.
- For an API, protocol, or library: the callers of that API — other services, client code, plugins, or agents.
- For a CLI tool or developer-facing surface: the developer invoking it.

The spec should describe behavior from that consumer's perspective: the shape of the surface, the operations they can perform, what they see back, invariants they can rely on, and edge cases they must handle — without prescribing how the surface is implemented underneath.

If your workflow uses a companion technical spec (`TECH.md` or equivalent), write `PRODUCT.md` first and derive the technical plan from it. If your project does not use a formal technical companion document, still write Behavior in a way that implementation planning can reference directly.

## Spec location and naming

Default to `specs/<id>/PRODUCT.md` unless the repository already has a different spec convention.

Use `<id>` as one of:

- an issue-tracker key (e.g. `APP-1234`, `PROJ-99`)
- a short kebab-case feature name (e.g. `vertical-tabs-hover-sidecar`)

If `specs/` is used, keep direct children consistently id-named (avoid engineer-named folders).

Issue references are optional. If no issue key exists, ask for a feature name to use as the directory id. Only create a ticket when the user explicitly asks.

## Before writing

Gather only the context you need: directory id (issue key or feature name), feature summary, target users, key behaviors, edge cases, and expected validation approach. Ask the user for missing context rather than guessing.

### Design mocks

If the feature has UI or interaction design, ask whether a mock/prototype exists before drafting Behavior, and include the link in the spec when provided. A mock is often the most reliable source of truth for visual states, spacing, and edge-case layouts.

- If a link is provided, include a short `## Design mock` section (or inline near the top of Behavior) as `Design mock: <link>`.
- If no mock exists, note `Design mock: none provided` so the absence is explicit.
- If the feature is purely non-visual (e.g., backend model/API/CLI), skip this question and omit the section.

Do not silently drop design context; explicit "none provided" is better than ambiguity for visual features.

## Structure

Required sections:

1. **Summary** — 1–3 sentences describing the feature and desired outcome.
2. **Behavior** — The core of the spec. An exhaustive English description of how the feature works, written as numbered, testable invariants.

Optional sections — include only when they add signal beyond the core. Omit the heading entirely if empty; do not write "None" placeholders.

- **Problem** — Include only when motivation is not obvious from Summary.
- **Goals / Non-goals** — Include when scope is ambiguous or contested.
- **Design mock** — Include with a link when one exists, or `Design mock: none provided` when visual design matters but no mock exists.
- **Open questions** — Prefer inline `**Open question:** ...` near relevant behavior. Add a dedicated section only if multiple unresolved questions need collection.

Do not add detailed test plans in `PRODUCT.md` unless your repository convention explicitly requires it. Keep `PRODUCT.md` focused on externally observable behavior.

## The Behavior section

Behavior is the spec. Everything else is framing.

The goal of Behavior is a complete English description of how the feature works, detailed enough that implementation planning can be written directly from it without guesswork. If a reader finishes Behavior with unanswered "what happens when..." questions, the section is not done.

Describe, at minimum:

- Default behavior and happy-path user flow.
- Every user-visible state and transitions between them.
- All inputs the user can provide and how the feature responds.
- Empty states, error states, loading / pending states, and cancellation.
- Edge cases a reasonable implementer might miss — permission denied, offline, timeouts, races, concurrent instances, stale or missing data, focus loss mid-interaction, interactions with adjacent features.
- Keyboard, accessibility, and focus expectations where relevant.
- Invariants that must hold at all times and behaviors that must not regress.

Length Behavior to match feature complexity. Trivial features may need a handful of invariants; complex features may need many, with sub-sections per flow or state. Keep other sections thin so Behavior carries the depth.

## Length heuristic

Behavior should be as long as the feature requires — do not trim edge cases to hit a line target. The heuristic below applies mostly to framing sections (Summary, optional sections): keep them concise so document length reflects real behavior complexity.

- Trivial fix or narrow UI tweak: usually no spec.
- Small feature (single module, few edge cases): framing plus Behavior typically ~30–60 lines total.
- Medium feature (cross-module, multiple states): typically ~80–150 lines total.
- Large or behaviorally rich feature: longer is expected, with most length in Behavior.

If you are repeating the same idea across Summary, Problem, Goals, and Behavior, collapse framing — not Behavior detail.

## Writing guidance

- Prefer concrete, observable behavior over aspirational wording.
- Write Behavior as numbered invariants rather than prose when possible.
- Capture invariants that must not regress and edge cases that are easy to miss.
- Avoid implementation details unless unavoidable for UX clarity.
- Each section should earn its place — remove boilerplate.

## Keep the spec current

Specs can ship in the same PR/branch/change set as implementation. As implementation evolves, update `PRODUCT.md` in the same change when externally observable behavior changes.

For large features, you may optionally keep a `DECISIONS.md` file summarizing concrete decisions made during design and implementation.

## Related Skills

- `implement-specs`
- `write-tech-spec`
- `spec-driven-development`

## Example Behavior section

Sample Behavior for a hypothetical feature: rendering Markdown tables in a product's rich content panel.

````markdown
## Behavior

1. When a rendered content panel contains a Markdown table (header row, separator row, and one or more body rows delimited by `|`), the table renders as a formatted table, not raw pipe-delimited text.

2. The table renders with:
   - A visually distinct header row.
   - Alignment based on separator syntax: `|:---|` left, `|:---:|` center, `|---:|` right.
   - Visible row separators (or equivalent spacing) consistent with the active theme.

3. Inline markdown inside a cell (bold, italic, inline code, links, strikethrough) renders consistently with inline markdown elsewhere in the panel.

4. Column widths fit natural content when possible. Very long cell content wraps within its column instead of forcing extreme width.
   - **Open question:** if wrapping makes a row excessively tall, should the row fully expand or use a "show more" affordance?

5. If total table width exceeds container width, the table becomes horizontally scrollable within the panel. Vertical page/panel scrolling remains independent.

6. On container resize (window resize, pane split, sidebar toggle), the table reflows without losing row or column order.

7. Empty cells render visibly empty (no placeholder text). Rows with all empty cells still render as rows.

8. A table with header + separator and zero body rows renders as header-only table, not raw text.

9. Single-column tables render as one-column tables (not transformed into a different structure).

10. Malformed tables fall back gracefully:
    - Missing separator row -> render as plain/preformatted text.
    - Ragged rows -> missing cells render empty; extra cells remain visible.
    - Truncated final row -> render partial table without crashing.

11. For streaming/incremental content, rows append as data arrives. Before table recognition is complete, pre-separator lines remain plain text.

12. Selection and copy:
    - Selecting across cells captures visible text.
    - Copying selected cells outputs tab-separated text by default.
    - An affordance can copy original markdown source.

13. In-panel search matches cell text, highlights matches in place, and scrolls horizontally/vertically as needed to reveal off-screen matches.

14. Sharing/exporting the content preserves original markdown source unless the user explicitly selects a rendered export format.

15. Theming uses active product theme tokens (borders, header backgrounds, row styling, link/code styles). No hard-coded colors.

16. Markdown table rendering is consistent across all product surfaces that support markdown (e.g., notes, comments, generated responses).

17. Non-table text containing `|` characters must not be misrendered as a table when separator syntax is absent.
````
