// routes.js
// Converts a parsed route assignment into a polyline of waypoints (in yards,
// x = horizontal from center, y = yards downfield from the line of scrimmage)
// for a given player's starting alignment.

const DEFAULT_DEPTH = {
  fly: 18,
  post: 12,
  corner: 12,
  out: 10,
  in: 12,
  slant: 3,
  flat: 2,
  curl: 10,
  comeback: 14,
  pivot: 7,
  hitch: 6,
  drag: 5,
  screen: 0,
  wheel: 3,
  fade: 14,
};

// Routes that break toward the sideline ("out" family) vs toward the
// middle of the field ("in" family). Used to resolve break direction from
// a player's alignment when the caller didn't give an explicit side.
const OUT_FAMILY = new Set(["out", "flat", "corner", "comeback", "wheel", "fade", "screen"]);
const IN_FAMILY = new Set(["in", "post", "slant", "drag", "curl", "pivot"]);

/**
 * Resolves +1 (toward right sideline) or -1 (toward left sideline) for the
 * literal break direction of a route.
 */
function resolveDir(route, x0, direction, strongSideSign) {
  if (direction === "left") return -1;
  if (direction === "right") return 1;
  if (direction === "strong") return strongSideSign;
  if (direction === "weak") return -strongSideSign;

  // No explicit direction spoken - fall back to alignment convention.
  const align = x0 > 0 ? 1 : x0 < 0 ? -1 : strongSideSign;
  if (OUT_FAMILY.has(route)) return align;
  if (IN_FAMILY.has(route)) return -align;
  return align;
}

/**
 * Builds a waypoint list (array of [x, y] in yards) for a route.
 * @param {string} route - one of the keys in DEFAULT_DEPTH, or null/unrecognized.
 * @param {{x:number,y:number}} start - starting alignment in yards (y=0 at LOS).
 * @param {number|null} depthOverride - explicit yard number spoken, if any.
 * @param {string|null} direction - "left"|"right"|"strong"|"weak"|null.
 * @param {number} strongSideSign - +1 if strong side is right, -1 if left.
 */
function buildRoutePoints(route, start, depthOverride, direction, strongSideSign) {
  const { x: x0, y: y0 } = start;

  if (!route) {
    return { points: [[x0, y0]], dir: null };
  }

  const dir = resolveDir(route, x0, direction, strongSideSign);
  const depth = depthOverride != null ? depthOverride : DEFAULT_DEPTH[route] ?? 10;

  const p = (x, y) => [x, y];
  let points;

  switch (route) {
    case "fly":
      points = [p(x0, y0), p(x0, y0 + depth)];
      break;
    case "post":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 8, y0 + depth + 8)];
      break;
    case "corner":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 8, y0 + depth + 8)];
      break;
    case "out":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 6, y0 + depth)];
      break;
    case "in":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 8, y0 + depth)];
      break;
    case "slant":
      points = [p(x0, y0), p(x0, y0 + 2.5), p(x0 + dir * 6, y0 + 2.5 + 4)];
      break;
    case "flat":
      points = [p(x0, y0), p(x0, y0 + 1), p(x0 + dir * 6, y0 + 1)];
      break;
    case "curl":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 1.5, y0 + depth - 2.5)];
      break;
    case "comeback":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 4, y0 + depth - 4)];
      break;
    case "pivot":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 3, y0 + depth - 5)];
      break;
    case "hitch":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0, y0 + depth - 1)];
      break;
    case "drag":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 16, y0 + depth + 1)];
      break;
    case "screen":
      points = [p(x0, y0), p(x0, y0 - 1), p(x0 + dir * 3, y0 - 1)];
      break;
    case "wheel":
      points = [p(x0, y0), p(x0, y0 + depth), p(x0 + dir * 4, y0 + depth), p(x0 + dir * 4, y0 + depth + 12)];
      break;
    case "fade":
      points = [p(x0, y0), p(x0 + dir * 2, y0 + 4), p(x0 + dir * 4, y0 + depth)];
      break;
    default:
      points = [p(x0, y0), p(x0, y0 + 8)];
  }

  return { points, dir };
}

/**
 * Builds a short movement path for a quarterback action (rollout/scramble).
 */
function buildQbPoints(action, start, direction, strongSideSign) {
  const { x: x0, y: y0 } = start;
  if (!action) return { points: [[x0, y0]], dir: null };

  const dir = resolveDir("out", x0, direction, strongSideSign);
  if (action === "rollout") {
    return { points: [[x0, y0], [x0 + dir * 6, y0 - 1]], dir };
  }
  if (action === "scramble") {
    return { points: [[x0, y0], [x0 + dir * 4, y0 + 3]], dir };
  }
  return { points: [[x0, y0]], dir: null };
}

if (typeof module !== "undefined") {
  module.exports = { buildRoutePoints, buildQbPoints, DEFAULT_DEPTH };
}
