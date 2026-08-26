// parser.js
// Rule-based parser that turns a spoken/typed play call into per-position
// route assignments for the 5-player set: X, Y, Z, S, Q.

const POSITIONS = ["x", "y", "z", "s", "q"];

// Route synonyms, checked longest-phrase-first so e.g. "shallow cross"
// matches before a bare "cross".
const ROUTE_SYNONYMS = [
  ["wheel", ["wheel route", "wheel"]],
  ["screen", ["screen pass", "screen"]],
  ["comeback", ["comeback", "come back"]],
  ["pivot", ["pivot route", "return route", "pivot", "return"]],
  ["corner", ["corner route", "corner"]],
  ["post", ["post corner", "post route", "post"]],
  ["drag", ["shallow cross", "drag route", "drag", "cross"]],
  ["slant", ["slant route", "slant"]],
  ["curl", ["curl route", "curl", "hook"]],
  ["hitch", ["hitch route", "hitch", "stop route", "stop"]],
  ["fade", ["fade route", "fade", "back shoulder"]],
  ["flat", ["flat route", "flat"]],
  ["out", ["out route", "out cut", "out"]],
  ["in", ["in cut", "in route", "dig route", "dig", "in"]],
  ["fly", ["fly route", "go route", "streak", "fly", "clear out", "go"]],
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

/** Builds a word-boundary regex source for a (possibly multi-word) phrase. */
function phrasePattern(phrase) {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return "\\b" + escaped.replace(/\s+/g, "\\s+") + "\\b";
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
  const text = normalize(rawText);
  const { formation, side, start, end } = findFormationAndSide(text);
  const strongSide = (formation && side) ? side : strongSideDefault;
  // Strip the matched formation+side span before splitting into per-position
  // clauses, so it can't be misread as an incidental route direction by
  // whichever position's clause it would otherwise fall inside.
  const textForClauses = formation ? text.slice(0, start) + " " + text.slice(end) : text;
  const clauses = splitByPosition(textForClauses);

  const assignments = {};
  for (const pos of POSITIONS) {
    const clause = clauses[pos];
    if (!clause) {
      assignments[pos] = null;
      continue;
    }

    const direction = findDirection(clause);
    const depth = findDepth(clause);
    const action = findAction(clause);
    // An explicit QB action (rollout/scramble/protect) takes precedence over
    // an incidentally-matched route word (e.g. "out" inside "rolls out").
    const route = action ? null : findRoute(clause);

    if (!route && !action) {
      assignments[pos] = { raw: clause.trim(), route: null, direction, depth, action: null, recognized: false };
      continue;
    }

    assignments[pos] = {
      raw: clause.trim(),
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
