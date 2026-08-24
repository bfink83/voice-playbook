// field.js
// Renders the 5-player formation and their routes into the SVG field.

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Returns the starting alignment (in yards, y=0 at LOS, positive y = downfield)
 * for each of the 5 positions, mirrored by which side is "strong".
 */
function getFormation(strongSideSign) {
  return {
    s: { x: 0, y: 0 },
    q: { x: 0, y: -4 },
    x: { x: -13 * strongSideSign, y: 0 },
    y: { x: 6 * strongSideSign, y: 0 },
    z: { x: 11 * strongSideSign, y: -1 },
  };
}

function el(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function toSvg([x, y]) {
  return [x, -y];
}

function pointsToPath(points) {
  const svgPoints = points.map(toSvg);
  return svgPoints.map((p, i) => (i === 0 ? `M ${p[0]} ${p[1]}` : `L ${p[0]} ${p[1]}`)).join(" ");
}

function drawFieldBackground(svg) {
  for (let yard = -25; yard <= 5; yard += 5) {
    const isLos = yard === 0;
    const line = el("line", {
      x1: -20, x2: 20, y1: yard, y2: yard,
      stroke: isLos ? "var(--los-line)" : "var(--field-line)",
      "stroke-width": isLos ? 0.2 : 0.08,
    });
    svg.appendChild(line);
  }
}

function ensureArrowMarker(svg, color, id) {
  let defs = svg.querySelector("defs");
  if (!defs) {
    defs = el("defs", {});
    svg.appendChild(defs);
  }
  if (svg.querySelector(`#${id}`)) return;
  const marker = el("marker", {
    id, markerWidth: 6, markerHeight: 6, refX: 4, refY: 3,
    orient: "auto", markerUnits: "strokeWidth",
  });
  const path = el("path", { d: "M0,0 L6,3 L0,6 Z", fill: color });
  marker.appendChild(path);
  defs.appendChild(marker);
}

function drawPlayer(svg, pos, coord, color) {
  const [sx, sy] = toSvg([coord.x, coord.y]);
  const circle = el("circle", { cx: sx, cy: sy, r: 1, fill: color, stroke: "#12161b", "stroke-width": 0.15 });
  const label = el("text", {
    x: sx, y: sy + 0.4, "text-anchor": "middle",
    "font-size": 1.2, "font-weight": 700, fill: "#12161b",
  });
  label.textContent = pos.toUpperCase();
  svg.appendChild(circle);
  svg.appendChild(label);
}

function drawRoute(svg, pos, points, color, routeName, recognized) {
  if (points.length < 2) return;
  const markerId = `arrow-${pos}`;
  ensureArrowMarker(svg, color, markerId);

  const path = el("path", {
    d: pointsToPath(points),
    fill: "none",
    stroke: color,
    "stroke-width": 0.3,
    "stroke-dasharray": recognized ? "none" : "0.6 0.4",
    "marker-end": `url(#${markerId})`,
  });
  svg.appendChild(path);

  if (routeName) {
    const [ex, ey] = toSvg(points[points.length - 1]);
    const label = el("text", {
      x: ex + 1, y: ey, "font-size": 1.1, fill: color, "font-weight": 600,
    });
    label.textContent = routeName;
    svg.appendChild(label);
  }
}

/**
 * Renders the full play onto the given <svg> element.
 * @param {SVGElement} svg
 * @param {{strongSide:string, assignments:Object}} parsed
 */
function renderPlay(svg, parsed) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  const strongSideSign = parsed.strongSide === "left" ? -1 : 1;
  const formation = getFormation(strongSideSign);

  drawFieldBackground(svg);

  for (const pos of POSITIONS) {
    const coord = formation[pos];
    const assignment = parsed.assignments[pos];
    const color = `var(--${pos}-color)`;

    if (assignment) {
      const isQb = pos === "q";
      const built = isQb
        ? buildQbPoints(assignment.action, coord, assignment.direction, strongSideSign)
        : buildRoutePoints(assignment.route, coord, assignment.depth, assignment.direction, strongSideSign);

      const label = assignment.recognized
        ? (assignment.route || assignment.action || "")
        : (assignment.raw ? "?" : "");

      drawRoute(svg, pos, built.points, color, label, assignment.recognized);
    }

    drawPlayer(svg, pos, coord, color);
  }
}
