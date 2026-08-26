// parser.js
// Rule-based parser that turns a spoken/typed play call into per-position
// route assignments for the 5-player set: X, Y, Z, S, Q.

const POSITIONS = ["x", "y", "z", "s", "q"];

// Inserted in place of a stripped formation/bulk-route span (see
// parsePlayCall) instead of a bare space. Removing matched text can make
// previously non-adjacent words touch -- e.g. stripping "trips right" out
// of "corner from trips right x runs a post" would otherwise leave "from"
// sitting directly before "x", fabricating a reversed-dictation trigger
// ("from x") that never existed in the original wording. It's inserted only
// after normalize() has already run (which only strips [^a-z0-9\s] once, at
// the very start), so it survives intact; it's stripped back out before
// anything derived from clause text is displayed (see stripSpliceMarkers).
//
// Deliberately asymmetric, not a uniform wall: normalizeFromPhrasing's own
// \bfrom\s*$ check treats it as impassable (see above), but phrasePattern
// treats it as an equivalent to whitespace, letting a known multi-word
// phrase -- "all curls", "back shoulder" -- still join up correctly if a
// formation/bulk call happens to interrupt it mid-phrase, since that's a
// real, documented pattern (a formation re-called between positions). The
// accepted trade-off: this bridging is generic, not phrase-specific, so it
// can equally join the two halves of an unrelated compound route phrase if
// one is (very unnaturally) interrupted mid-word-pair by a formation/bulk
// call -- e.g. "shallow [trips right] cross" resolving as one "shallow
// cross" (drag) call. Requiring the interjection to land literally between
// the two words of an existing phrase makes this impractical to trigger by
// accident; the alternative (no bridging) reintroduces the bug this exists
// to fix on a genuinely common pattern, so it's kept.
const SPLICE_MARKER = String.fromCharCode(0);

// Route synonyms, checked longest-phrase-first so e.g. "shallow cross"
// matches before a bare "cross".
const ROUTE_SYNONYMS = [
  ["wheel", ["wheel route", "wheel", "wheels"]],
  ["screen", ["screen pass", "screen", "screens"]],
  ["comeback", ["comeback", "come back", "comebacks"]],
  ["pivot", ["pivot route", "return route", "pivot", "return", "pivots"]],
  ["corner", ["corner route", "corner", "corners"]],
  ["post", ["post corner", "post route", "post", "posts"]],
  ["drag", ["shallow cross", "drag route", "drag", "cross", "drags"]],
  ["slant", ["slant route", "slant", "slants"]],
  ["curl", ["curl route", "curl", "hook", "curls"]],
  ["hitch", ["hitch route", "hitch", "stop route", "stop", "hitches"]],
  ["fade", ["fade route", "fade", "back shoulder", "fades"]],
  ["flat", ["flat route", "flat", "flats"]],
  ["out", ["out route", "out cut", "out", "outs"]],
  ["in", ["in cut", "in route", "dig route", "dig", "in", "digs"]],
  ["fly", ["fly route", "go route", "streak", "fly", "clear out", "go", "vert", "verts"]],
];

const DIRECTION_WORDS = {
  strong: ["strong side", "strongside", "strong"],
  weak: ["weak side", "weakside", "weak"],
  left: ["left"],
  right: ["right"],
};

// Formation synonyms, checked in this order so more-specific multi-word
// phrases match before a shorter phrase that's a word-boundary substring of
// them (e.g. "trips bunch" must win over bare "trips").
const FORMATION_SYNONYMS = [
  ["a1", ["a1", "a 1", "a one"]],
  ["quadsBunch", ["quads bunch", "quad bunch"]],
  ["tripsBunch", ["trips bunch", "trip bunch"]],
  ["trips", ["trips"]],
  ["twins", ["twins", "doubles"]],
];

const FORMATION_LABELS = {
  twins: "Twins",
  trips: "Trips",
  quadsBunch: "Quads Bunch",
  tripsBunch: "Trips Bunch",
  a1: "A1",
};

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, twenty: 20,
};

function normalize(text) {
  return " " + text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim() + " ";
}

/** Removes any SPLICE_MARKER left over in a clause before it's displayed. */
function stripSpliceMarkers(str) {
  return str.split(SPLICE_MARKER).join(" ").replace(/\s+/g, " ").trim();
}

// Connector words that reset the "how far back does a reversed clause reach"
// lookback in normalizeFromPhrasing (see below). None of these appear in
// ROUTE_SYNONYMS/DIRECTION_WORDS/findAction's phrases, so treating them as
// boundaries doesn't risk splitting a legitimate route/direction/action
// phrase in half.
const CLAUSE_CONNECTORS = ["then", "and", "now", "next"];

/**
 * Rewrites every "<segment> from <letter>" occurrence into "<letter>
 * <segment>" (dropping "from"), so the existing forward-only splitByPosition
 * -- which only ever attributes text *after* a letter to that letter -- also
 * handles the reversed "dig from x" style of calling a route, not just
 * "x has a dig". Runs before everything else in parsePlayCall.
 *
 * <segment> is bounded on the left by the nearest CLAUSE_CONNECTORS word --
 * but only when the *immediately preceding* letter was itself forward-style
 * (i.e. there's an actual forward clause right there that could be
 * swallowed). This is deliberately narrower than "any earlier letter was
 * forward-style": when two reversed clauses are chained back-to-back (e.g.
 * "dig from x, curl from y"), the entire `between` span for the second one
 * belongs to it alone -- there's no forward clause sitting in that gap to
 * protect -- so applying a connector bound there does more harm than good.
 * A connector word can appear as ordinary content within a route's own
 * description (e.g. "hook and ladder"), and "last connector occurrence
 * anywhere in `between`" can't tell that apart from a genuine clause
 * separator; narrowing to only the case that actually needs protecting
 * shrinks how often that ambiguity can bite. Two known bugs this specific
 * guard fixed: applying the bound to the very first letter in the text (no
 * earlier clause exists to protect, so splitByPosition -- which discards
 * everything before the first letter it finds -- just silently drops real
 * content instead, e.g. "roll out and throw from q" losing "roll out and"
 * entirely) and applying it after a chained reversed clause (e.g. "dig from
 * x hook and ladder from y" corrupting `x`'s own clause via a connector
 * word inside `y`'s unrelated content).
 *
 * Known accepted limitation: this narrowing doesn't fully close the gap --
 * a genuine forward clause immediately followed by a reversed clause whose
 * OWN content happens to contain a connector word can still misattribute,
 * whether or not there's a real separator word between the two clauses:
 * "s stays in to block then hook and ladder from x" (real "then" separator,
 * but "and" inside "hook and ladder" looks like an even later boundary) and
 * "x has a hook and ladder from y" (no separator at all -- the reversed
 * clause's own content starts right where the forward one ends) both split
 * in the wrong place. In practice this is milder than it sounds: a
 * recognized route word (like "hook") still resolves correctly wherever it
 * ends up, since findRoute/findAction scan the whole clause regardless of
 * exactly where it got split -- what's actually at risk is words *outside*
 * any recognized phrase near the split point. None of the actual
 * ROUTE_SYNONYMS/DIRECTION_WORDS/findAction phrases contain these connector
 * words, so this only bites on free-form filler around a recognized
 * route/action word, not on the recognized phrase itself. Reliably
 * distinguishing "connector as separator" from "connector as ordinary
 * content" in general would need real punctuation preserved through
 * normalize() -- too large a change for a single-user app; this is accepted
 * as a residual gap, same spirit as the comma-only limitation below.
 *
 * Separately: mixed styles with NO connector word between them at all
 * (e.g. "s stays in to block, dig from x" -- normalize() strips the comma
 * to plain whitespace before this function ever sees the text) still
 * misparse the same way: the earlier letter's clause is swallowed into the
 * reversed one. Saying "then"/"and" between clauses when mixing styles
 * avoids both this and the case above, in practice.
 */
function normalizeFromPhrasing(text) {
  const letterRe = /\b(x|y|z|s|q)\b/g;
  let result = "";
  let cursor = 0;
  let precedingLetterWasForward = false;
  let m;
  while ((m = letterRe.exec(text)) !== null) {
    const letterStart = m.index;
    const letterEnd = m.index + m[0].length;
    const between = text.slice(cursor, letterStart);
    const fromMatch = between.match(/\bfrom\s*$/);
    if (fromMatch) {
      let segmentStart = 0;
      // A SPLICE_MARKER means a formation/bulk-route span was stripped right
      // here -- known-unrelated content, not ambiguous filler -- so it's
      // always a hard boundary, regardless of the preceding letter's style.
      const markerIndex = between.lastIndexOf(SPLICE_MARKER);
      if (markerIndex >= 0) segmentStart = markerIndex + SPLICE_MARKER.length;
      if (precedingLetterWasForward) {
        for (const connector of CLAUSE_CONNECTORS) {
          const re = new RegExp("\\b" + connector + "\\b", "g");
          let cm;
          let lastEnd = -1;
          while ((cm = re.exec(between)) !== null) lastEnd = cm.index + cm[0].length;
          if (lastEnd > segmentStart) segmentStart = lastEnd;
        }
      }
      const preserved = between.slice(0, segmentStart);
      const segment = between.slice(segmentStart, fromMatch.index);
      result += preserved + " " + m[1] + " " + segment + " ";
      precedingLetterWasForward = false;
    } else {
      result += between + m[1];
      precedingLetterWasForward = true;
    }
    cursor = letterEnd;
  }
  result += text.slice(cursor);
  return result;
}

/** Builds a word-boundary regex source for a (possibly multi-word) phrase. */
function phrasePattern(phrase) {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A multi-word phrase's internal words may be separated by whitespace OR a
  // SPLICE_MARKER left behind by an earlier strip (see parsePlayCall) --
  // e.g. a formation call re-stated mid-sentence, once removed, shouldn't
  // stop "all curls" or "back shoulder" from still being recognized as one
  // phrase. This is intentionally different from normalizeFromPhrasing's own
  // \bfrom\s*$ check, which is NOT built from this helper and deliberately
  // treats the marker as a hard wall instead -- unlike a known compound
  // phrase, "from" is a generic word with no specific partner, so bridging
  // it across a stripped gap would fabricate a pattern that was never there.
  const separator = "(?:\\s|" + SPLICE_MARKER + ")+";
  return "\\b" + escaped.replace(/\s+/g, separator) + "\\b";
}

/** Word-boundary phrase match, so e.g. "out" doesn't match inside "route". */
function containsPhrase(clause, phrase) {
  return new RegExp(phrasePattern(phrase)).test(clause);
}

function findDirection(clause) {
  for (const dir of Object.keys(DIRECTION_WORDS)) {
    for (const phrase of DIRECTION_WORDS[dir]) {
      if (containsPhrase(clause, phrase)) return dir;
    }
  }
  return null;
}

function findDepth(clause) {
  const digitMatch = clause.match(/\b(\d{1,2})\s*(yard|yd)/);
  if (digitMatch) return parseInt(digitMatch[1], 10);

  for (const word of Object.keys(NUMBER_WORDS)) {
    const re = new RegExp("\\b" + word + "\\s*(yard|yd)");
    if (re.test(clause)) return NUMBER_WORDS[word];
  }
  return null;
}

function findRoute(clause) {
  for (const [route, phrases] of ROUTE_SYNONYMS) {
    for (const phrase of phrases) {
      if (containsPhrase(clause, phrase)) return route;
    }
  }
  return null;
}

/**
 * Looks for "all <route>" anywhere in the text (e.g. "all curls"), meant to
 * assign that route to every receiver not otherwise individually mentioned.
 * Self-corrections resolve to whichever "all <route>" phrase occurs last, by
 * the same last-occurrence-wins convention as findFormationAndSide.
 *
 * Unlike findFormationAndSide, this returns *every* deduped candidate span,
 * not just the winning one -- because formation words never appear inside
 * ROUTE_SYNONYMS, so a stray non-winning formation mention left in the text
 * is harmless, but "all curls" is built from ROUTE_SYNONYMS words, so a
 * stray leftover non-winning mention is NOT inert: e.g. in "S runs a flat,
 * all curls, no, all posts", failing to strip the non-winning "all curls"
 * span would leave "curls" sitting inside S's own clause, and since curl is
 * checked before flat in ROUTE_SYNONYMS, it would silently overwrite S's
 * explicit flat route.
 */
function findAllRoute(text) {
  const matches = [];
  for (const [route, phrases] of ROUTE_SYNONYMS) {
    for (const phrase of phrases) {
      const re = new RegExp(phrasePattern("all " + phrase), "g");
      let m;
      while ((m = re.exec(text)) !== null) {
        matches.push({ route, start: m.index, end: m.index + m[0].length });
      }
    }
  }
  if (matches.length === 0) return { route: null, spans: [] };

  matches.sort((a, b) => a.start - b.start);
  const candidates = [];
  for (const m of matches) {
    if (candidates.length && candidates[candidates.length - 1].start === m.start) continue;
    candidates.push(m);
  }

  const route = candidates[candidates.length - 1].route;
  return { route, spans: candidates };
}

/**
 * Looks for the most recently spoken formation name + Left/Right side,
 * anywhere in the text -- not just before the first position letter, since
 * a formation can be (re)called after some positions have already been
 * assigned (including in an accumulating voice transcript, where onFinal
 * fires with the whole session's text each time; see speech.js).
 *
 * A formation is only recognized when a Left/Right side is found between it
 * and the next standalone position letter, since every formation is always
 * called as "<name> Left/Right" -- this also keeps an unrelated phrase like
 * "a 1" (count/cadence) from being mistaken for the A1 formation when no
 * side follows it. If the most recent formation mention has no side
 * attached, earlier mentions are checked instead, so one incomplete trailing
 * mention doesn't discard an earlier, fully-specified call.
 *
 * Returns the matched span (start/end indices into `text`) so the caller can
 * strip it out before splitting into per-position clauses -- otherwise the
 * formation's own "left"/"right" would leak into and corrupt whichever
 * position's clause it fell inside.
 */
function findFormationAndSide(text) {
  const none = { formation: null, side: null, start: -1, end: -1 };

  // Collect every formation-phrase occurrence. FORMATION_SYNONYMS lists more
  // specific phrases first (e.g. "trips bunch" before bare "trips"), so when
  // two phrases match at the same start index, the first one collected here
  // is the more specific one.
  const matches = [];
  for (const [key, phrases] of FORMATION_SYNONYMS) {
    for (const phrase of phrases) {
      const re = new RegExp(phrasePattern(phrase), "g");
      let m;
      while ((m = re.exec(text)) !== null) {
        matches.push({ formation: key, start: m.index, end: m.index + m[0].length });
      }
    }
  }
  if (matches.length === 0) return none;

  // Sort by position; for ties, keep the more-specific entry (see above).
  matches.sort((a, b) => a.start - b.start);
  const candidates = [];
  for (const m of matches) {
    if (candidates.length && candidates[candidates.length - 1].start === m.start) continue;
    candidates.push(m);
  }

  // Walk from most recent to least recent, returning the first one that has
  // an attached side.
  for (let i = candidates.length - 1; i >= 0; i--) {
    const cand = candidates[i];
    const after = text.slice(cand.end);
    const nextPos = after.match(/\b(x|y|z|s|q)\b/);
    const window = nextPos ? after.slice(0, nextPos.index) : after;

    const leftMatch = window.match(/\bleft\b/);
    const rightMatch = window.match(/\bright\b/);
    let side = null;
    let sideEnd = cand.end;
    if (leftMatch && (!rightMatch || leftMatch.index < rightMatch.index)) {
      side = "left";
      sideEnd = cand.end + leftMatch.index + leftMatch[0].length;
    } else if (rightMatch) {
      side = "right";
      sideEnd = cand.end + rightMatch.index + rightMatch[0].length;
    }

    if (side) return { formation: cand.formation, side, start: cand.start, end: sideEnd };
  }

  return none;
}

function findAction(clause) {
  if (/\brollout\b|\broll(?:s|ing)?\s+out\b|\bbootleg\b|\bboot\b/.test(clause)) return "rollout";
  if (/\bscrambles?\b/.test(clause)) return "scramble";
  if (/\bstays?\s+in\b|\bpass\s+protects?\b|\bblocks?\b|\bmax\s+protect\b/.test(clause)) return "protect";
  return null;
}

/**
 * Splits normalized text into clauses keyed by position letter, based on the
 * order those letters appear as standalone words (e.g. "the x receiver ...").
 */
function splitByPosition(text) {
  const matches = [];
  const re = /\b(x|y|z|s|q)\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    matches.push({ pos: m[1], index: m.index, end: m.index + m[0].length });
  }

  const clauses = {};
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].end;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const clause = text.slice(start, end);
    // Last mention of a position wins if it's spoken more than once.
    clauses[matches[i].pos] = clause;
  }
  return clauses;
}

/**
 * Parses a play call string into structured assignments.
 * @param {string} rawText
 * @param {"left"|"right"} strongSideDefault
 * @returns {{ strongSide: string, formation: ?string, assignments: Object, raw: string }}
 */
function parsePlayCall(rawText, strongSideDefault = "right") {
  let text = normalize(rawText);

  // Formation and bulk-route detection run BEFORE normalizeFromPhrasing, on
  // the text in its original word order -- not after. normalizeFromPhrasing
  // relocates letters (moving "from x" text to precede the letter), which
  // can juxtapose words that were never adjacent in the original text (e.g.
  // "trips from x right away" -> "x" moves away from between "trips" and
  // "right", making them look adjacent) and fabricate a formation/bulk match
  // that was never actually there. Detecting first, on the untouched text,
  // is immune to that: a position letter that would have blocked a match
  // (like "x" between "trips" and "right" above) is still exactly where the
  // caller put it when these two functions look for one.
  const { formation, side, start, end } = findFormationAndSide(text);
  const strongSide = (formation && side) ? side : strongSideDefault;
  // Strip the matched formation+side span before splitting into per-position
  // clauses, so it can't be misread as an incidental route direction by
  // whichever position's clause it would otherwise fall inside. Use
  // SPLICE_MARKER, not a bare space, so normalizeFromPhrasing can't mistake
  // newly-adjacent words on either side of the gap for a genuine pattern.
  text = formation ? text.slice(0, start) + " " + SPLICE_MARKER + " " + text.slice(end) : text;

  // Same idea for "all <route>" -- strip every candidate span (not just the
  // winning one; see findAllRoute's doc comment for why) before splitting.
  const { route: bulkRoute, spans } = findAllRoute(text);
  for (const span of [...spans].sort((a, b) => b.start - a.start)) {
    text = text.slice(0, span.start) + " " + SPLICE_MARKER + " " + text.slice(span.end);
  }

  text = normalizeFromPhrasing(text);

  const clauses = splitByPosition(text);

  const assignments = {};
  for (const pos of POSITIONS) {
    const clause = clauses[pos];
    if (!clause) {
      // A bulk "all <route>" call fills in any receiver not individually
      // mentioned; Q never runs a route, so it's excluded.
      assignments[pos] = (bulkRoute && pos !== "q")
        ? { raw: "", route: bulkRoute, direction: null, depth: null, action: null, recognized: true }
        : null;
      continue;
    }

    const direction = findDirection(clause);
    const depth = findDepth(clause);
    const action = findAction(clause);
    // An explicit QB action (rollout/scramble/protect) takes precedence over
    // an incidentally-matched route word (e.g. "out" inside "rolls out").
    const route = action ? null : findRoute(clause);

    if (!route && !action) {
      assignments[pos] = { raw: stripSpliceMarkers(clause), route: null, direction, depth, action: null, recognized: false };
      continue;
    }

    assignments[pos] = {
      raw: stripSpliceMarkers(clause),
      route,
      direction,
      depth,
      action,
      recognized: true,
    };
  }

  return { strongSide, formation: formation || null, assignments, raw: rawText };
}

if (typeof module !== "undefined") {
  module.exports = { parsePlayCall, ROUTE_SYNONYMS, POSITIONS, FORMATION_SYNONYMS, FORMATION_LABELS };
}
