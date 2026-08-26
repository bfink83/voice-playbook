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

/** Word-boundary phrase match, so e.g. "out" doesn't match inside "route". */
function containsPhrase(clause, phrase) {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("\\b" + escaped.replace(/\s+/g, "\\s+") + "\\b");
  return re.test(clause);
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
 * Looks for a formation name + Left/Right side, searched only in the text
 * before the first standalone position letter (so a receiver's own route
 * direction, e.g. "Y has an out to the left", can't be mistaken for the
 * formation's side).
 */
function findFormationAndSide(text) {
  const posMatch = text.match(/\b(x|y|z|s|q)\b/);
  const prefix = posMatch ? text.slice(0, posMatch.index) : text;

  let formation = null;
  for (const [key, phrases] of FORMATION_SYNONYMS) {
    if (phrases.some((phrase) => containsPhrase(prefix, phrase))) {
      formation = key;
      break;
    }
  }

  let side = null;
  if (containsPhrase(prefix, "left")) side = "left";
  else if (containsPhrase(prefix, "right")) side = "right";

  return { formation, side };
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
  const clauses = splitByPosition(text);
  const { formation, side } = findFormationAndSide(text);
  const strongSide = (formation && side) ? side : strongSideDefault;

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
