# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Voice Playbook: a client-side-only web app that turns a spoken or typed American football play call (e.g. "the X receiver has a post, the Y receiver has a 10 yard out") into a route diagram for a fixed 5-player set — X, Y, Z, S (always centered), Q (quarterback, lined up behind S) — drawn on an SVG field.

No backend, no build step, no package.json. Plain HTML/CSS/JS loaded directly by the browser.

## Commands

There is no build/lint/test tooling installed in this repo — verification is done ad hoc:

- **Run the app**: `python3 -m http.server <port>` from the repo root, then open `http://localhost:<port>/index.html`. Voice input (`SpeechRecognition`) requires a secure context, so `localhost` is required — opening `index.html` directly via `file://` will not work for the mic.
- **Syntax-check JS after edits**: `node --check <file>.js` for each changed file (all files are plain scripts, not ES modules, but are also structured to be `require()`-able from Node for logic testing — see below).
- **Test parsing/route logic without a browser**: `parser.js` and `routes.js` both end with `if (typeof module !== "undefined") module.exports = {...}`, so their core functions (`parsePlayCall`, `buildRoutePoints`, etc.) can be exercised directly via `node -e '...'` scripts — this is the fast way to verify a parser or route-geometry change before touching the browser.
- **Browser/UI verification**: no test suite exists; changes have been verified ad hoc with Playwright (headless Chromium) driving the served page — filling the textarea, clicking buttons, reading back computed styles / SVG path `d` attributes / parsed-panel text, and screenshotting both themes. There's no committed test script; write one fresh into a scratch location when verifying UI behavior.

## Before pushing

Run two independent checks before a commit is pushed, each suited to a different job:

- **`code-reviewer` subagent** (`~/.claude/agents/code-reviewer.md`, user-level — applies to all projects, not just this one) for correctness bugs: logic errors, edge cases, broken control flow. It starts with fresh context, no memory of why the code was written a certain way, and reports findings via `ReportFindings`.
- **`/security-review`** (built-in skill) for security risks in the changed code, including secrets/credentials that shouldn't be committed. Must be run from inside a git repo; reviews the pending changes on the current branch.

## Architecture

### Script load order is a real dependency

`index.html` loads scripts in this order, and it matters:

```
parser.js → routes.js → field.js → speech.js → theme.js → main.js
```

There are no ES modules and no explicit `window.X =` exports (except `theme.js`, which self-wraps in an IIFE). Every other file defines top-level `const`/`function` bindings that become implicit globals — `field.js` calls `buildRoutePoints`/`buildQbPoints` from `routes.js`, `main.js` calls `parsePlayCall` from `parser.js` and `POSITIONS` from `parser.js`, etc. Reordering the `<script>` tags or introducing a new cross-file reference before its source file loads will fail silently or throw `ReferenceError` at runtime, not at edit time.

### Data flow

```
speech.js (mic) ──┐
                   ├─→ main.js: applyPlayCall(text) ─→ parser.js: parsePlayCall()
textarea (typed) ──┘                                          │
                                                                ▼
                                              per-position assignment: { route, direction, depth, action, recognized }
                                                                │
                                                                ▼
                                    main.js merges into persistent `currentAssignments` state
                                                                │
                                                                ▼
                                              field.js: renderPlay() ─→ routes.js: buildRoutePoints()/buildQbPoints()
                                                                │
                                                                ▼
                                                    SVG player dots + route polylines
```

- **`parser.js`**: rule-based NLP, no ML/external API. `splitByPosition` finds standalone `x`/`y`/`z`/`s`/`q` tokens via `\b(x|y|z|s|q)\b` and attributes each stretch of text between consecutive position letters to the preceding one (last mention of a letter in an utterance wins). `findRoute`/`findDirection`/`findAction` then scan each clause using `containsPhrase`, a word-boundary matcher — this exists specifically because naive substring matching previously caused false positives (e.g. "out" matching inside "route"). `ROUTE_SYNONYMS` is an ordered array; the **first** matching entry wins, so more specific multi-word synonyms must be listed appropriately relative to shorter ones that could be substrings of the same clause (two known, unfixed gaps: `"post corner"` resolves to `corner` not `post`, and `"clear out"` resolves to `out` not `fly`, since a shorter unrelated phrase for a different route is checked first — pre-existing, low-impact, not yet worth reordering the whole array over). `findFormationAndSide` detects a formation call (`FORMATION_SYNONYMS`) anywhere in the text, not just at the start — it walks matches from most recent to least recent and only accepts one with an attached Left/Right side (every formation is always called as "\<name\> Left/Right"; requiring the side is also what keeps an unrelated phrase like "a 1" from being mistaken for the A1 formation). The matched span is stripped out of the text before `splitByPosition` runs, so it can't leak into a receiver's clause as a spurious direction. `parsePlayCall` returns `formation: null` when no formation was mentioned in that utterance, mirroring how `assignments` merge incrementally (see `main.js` below).
- **`parser.js` — reversed dictation and bulk routes**: `parsePlayCall`'s pipeline is `normalize` → `findFormationAndSide` (strip its span) → `findAllRoute` (strip every candidate span) → `normalizeFromPhrasing` → `splitByPosition` → per-position loop. Formation/bulk-route detection deliberately run *before* `normalizeFromPhrasing`, on the text's original word order — `normalizeFromPhrasing` relocates letters (moving `"from x"` text to precede the letter), which can juxtapose words that were never adjacent in the source text and fabricate a formation/bulk-route match that was never actually said; detecting first, on untouched text, is immune to that. `normalizeFromPhrasing` rewrites `"<segment> from <letter>"` into `"<letter> <segment>"`, so `"dig from x"` parses the same as `"x has a dig"` — the existing forward-only `splitByPosition` never needs to know reversed phrasing exists. Its lookback for `<segment>` stops at a connector word (`then`/`and`/`now`/`next`) rather than unconditionally reaching back to the previous letter, but **only when the immediately preceding letter was itself forward-style** — two reversed clauses chained together share no gap that needs protecting, and bounding one by a connector word found inside the *other* reversed clause's own content (e.g. "and" inside "hook and ladder") would corrupt it instead of protecting anything. **Known, accepted limitation**: a forward clause immediately followed by a reversed clause whose own content happens to contain a connector word (with or without a real separator between them) can still misattribute — reliably telling "connector as separator" from "connector as ordinary content" would need real punctuation preserved through `normalize()`, too large a change for what it buys a single dictating user. `findAllRoute` detects `"all <route>"` (e.g. "all curls") anywhere in the text and fills every receiver (`x`/`y`/`z`/`s`, never `q`) not otherwise individually mentioned — it strips *every* candidate match, not just the self-correction winner, since (unlike formation words) `"all <route>"` phrases are built from `ROUTE_SYNONYMS` words, so a stray leftover non-winning mention would otherwise leak into and corrupt whichever position's clause it fell inside. **Deliberate design choice**: an "all &lt;route&gt;" command is a full override of every receiver, even ones individually assigned by an earlier, separate command that this command doesn't mention at all (e.g. "X has a fade" then, later, "all curls" replaces X's fade too) — "all" is a complete fresh instruction for the whole formation, not a gap-filler for unassigned receivers only; confirmed intentional, not a gap in the incremental-merge philosophy `currentAssignments` otherwise follows. Both stripping sites splice in `SPLICE_MARKER` (a runtime-constructed NUL character, never a raw byte in the source — that would make git treat the file as binary) instead of a bare space, so a formation/bulk-route span removed from the *middle* of otherwise-unrelated text can't fabricate a new adjacency: `normalizeFromPhrasing`'s `\bfrom\s*$` check treats the marker as an impassable wall, while `phrasePattern` (the word-boundary matcher `findRoute`/`findDirection`/`findAllRoute`/`findFormationAndSide` all use) treats it as equivalent to whitespace, so a real multi-word phrase like "all curls" or "back shoulder" still joins up correctly if a formation call happens to interrupt it mid-phrase. `stripSpliceMarkers` removes the marker before any clause text reaches a displayed value.
- **`routes.js`**: turns one parsed route into a waypoint polyline in yards (`y=0` at the line of scrimmage, positive `y` = downfield). Route types are split into `OUT_FAMILY` (breaks toward the sideline: out, flat, corner, comeback, wheel, fade, screen) and `IN_FAMILY` (breaks toward the middle: in, post, slant, drag, curl, pivot). `resolveDir` computes a signed direction from either an explicit spoken direction (left/right/strong/weak) or the player's alignment side, and that sign is used directly (not re-negated) in every route's point formula — a past bug here was an accidental double-negation that sent several route types the wrong way. Every waypoint is computed relative to the player's own start position, so it needs no changes when a formation moves that start position.
- **`field.js`**: pure rendering — takes `{ strongSide, formation, assignments }` and draws the selected formation (`getFormation(formationType, strongSideSign)`, looked up from the `FORMATIONS` table) plus each route as an SVG `<path>` with an arrowhead marker. `getFormation` derives `q` from whichever `s` position the formation layout produced (`q = {x: s.x, y: s.y - 4}`), so "Q directly behind S" is a structural guarantee rather than two literals that happen to match. Player/route colors are passed through as literal `var(--x-color)` etc. strings (not resolved via `getComputedStyle`), so they stay live-reactive when the CSS theme changes without needing a forced re-render.
- **`main.js`**: owns the persistent state in the app: `currentAssignments` (one of 5 positions → assignment object or `null`) and `currentFormation` (one of the `FORMATIONS` keys, default `"twins"`). `applyPlayCall(text)` parses new input and merges it in — **only positions actually mentioned in the new command are overwritten**, and `currentFormation` is only updated when the parse actually returned a formation; everything else is left as-is, so a play (and its formation) can be built up incrementally across multiple commands. `rerender()` re-draws `currentAssignments`/`currentFormation` without any parsing (used by the strong-side toggle and theme-change listener, both of which must never re-parse `textInput.value`, since it may contain an unsubmitted draft). `clearPlay()` resets everything (including `currentFormation` back to `"twins"`) and stops the mic if listening.
- **`theme.js`**: light/dark toggle. Defaults to `matchMedia("(prefers-color-scheme: dark)")`, persists an explicit user choice to `localStorage["playbook-theme"]`, and keeps following the OS setting live for users who haven't overridden it. Sets `data-theme` on `<html>` and dispatches a `themechange` `CustomEvent` on `document`.
- **`styles.css`**: theming via CSS custom properties in three layers — base `:root` (light defaults) → `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])` → `:root[data-theme="dark"]` explicit override. Field/route colors (`--field-green`, `--x-color`..`--q-color`, etc.) are theme-*independent* constants defined once, chosen to stay legible against the field, and against both light and dark panels.
- **`speech.js`**: thin `SpeechRecognition` wrapper. Note `finalTranscript` only resets on `start()` — during one continuous listening session it keeps accumulating and each `onFinal` callback fires with the *entire* accumulated transcript, not just the newest utterance.

### The 5-position model

Positions are always exactly `x`, `y`, `z`, `s`, `q` (lowercase internally; `POSITIONS` in `parser.js` is the canonical list). Every receiver lines up on the line of scrimmage (`y: 0`) — this is flag football, no linemen, so there's no reason for anyone to be set off the ball. S is always centered at `x: 0` in every formation, and Q is always directly behind S. Q is the only position with "actions" (rollout/scramble/protect) instead of receiver routes.

### Formations

Alignment is selectable via the `FORMATIONS` table in `field.js` — `twins` (default; also `"doubles"`), `trips`, `quadsBunch`, `tripsBunch`, and `a1` — each a function of `strongSideSign` (`+1` right, `-1` left) returning `{s, x, y, z}` in yards; `getFormation(formationType, strongSideSign)` looks one up (falling back to `twins` for an unrecognized/missing type) and derives `q`. A formation is called by voice/text as "\<name\> Left/Right" (e.g. "Trips Right", "A1 Left"); `FORMATION_SYNONYMS`/`findFormationAndSide` in `parser.js` detect it (see above). `main.js`'s `currentFormation` persists it across commands the same way `currentAssignments` persists route calls.
