// main.js
// Wires up the UI: mic button, text fallback, strong-side toggle, clear
// button, and triggers parsing + drawing.
//
// Play state persists across commands: a new command only overwrites the
// positions it actually mentions (see applyPlayCall), so a play can be
// built up incrementally ("X has a post" ... later ... "now change S to a
// pivot") until Clear Play resets it.

document.addEventListener("DOMContentLoaded", () => {
  const micBtn = document.getElementById("micBtn");
  const micLabel = document.getElementById("micLabel");
  const textInput = document.getElementById("textInput");
  const drawBtn = document.getElementById("drawBtn");
  const clearBtn = document.getElementById("clearBtn");
  const transcriptEl = document.getElementById("transcript");
  const statusEl = document.getElementById("status");
  const svg = document.getElementById("field");
  const parsedOutput = document.getElementById("parsedOutput");
  const strongLeftBtn = document.getElementById("strongLeft");
  const strongRightBtn = document.getElementById("strongRight");
  const formationLabelEl = document.getElementById("formationLabel");

  let strongSide = "right";
  let currentFormation = "twins";
  const emptyAssignments = () => ({ x: null, y: null, z: null, s: null, q: null });
  let currentAssignments = emptyAssignments();

  function syncStrongSideButtons(side) {
    strongLeftBtn.classList.toggle("active", side === "left");
    strongRightBtn.classList.toggle("active", side === "right");
  }

  function setStrongSide(side) {
    strongSide = side;
    syncStrongSideButtons(side);
    rerender();
  }

  strongLeftBtn.addEventListener("click", () => setStrongSide("left"));
  strongRightBtn.addEventListener("click", () => setStrongSide("right"));

  function renderParsedOutput(parsed) {
    parsedOutput.innerHTML = "";
    for (const pos of POSITIONS) {
      const assignment = parsed.assignments[pos];
      const card = document.createElement("div");
      card.className = "parsed-card" + (assignment ? "" : " empty");
      card.style.borderLeftColor = `var(--${pos}-color)`;

      const posLabel = document.createElement("div");
      posLabel.className = "pos-label";
      posLabel.textContent = pos.toUpperCase();
      card.appendChild(posLabel);

      const routeLabel = document.createElement("div");
      routeLabel.className = "route-label";
      if (!assignment) {
        routeLabel.textContent = "no call heard";
      } else if (!assignment.recognized) {
        routeLabel.textContent = `unrecognized: "${assignment.raw}"`;
      } else {
        const parts = [];
        if (assignment.depth) parts.push(`${assignment.depth}yd`);
        if (assignment.route) parts.push(assignment.route);
        if (assignment.action) parts.push(assignment.action);
        if (assignment.direction) parts.push(`(${assignment.direction})`);
        routeLabel.textContent = parts.join(" ") || "—";
      }
      card.appendChild(routeLabel);
      parsedOutput.appendChild(card);
    }
  }

  function rerender() {
    renderPlay(svg, { strongSide, formation: currentFormation, assignments: currentAssignments });
    renderParsedOutput({ assignments: currentAssignments });
    const sideLabel = strongSide === "left" ? "Left" : "Right";
    formationLabelEl.textContent = `${FORMATION_LABELS[currentFormation]} ${sideLabel}`;
  }

  function applyPlayCall(text) {
    if (!text || !text.trim()) return;
    const parsed = parsePlayCall(text, strongSide);
    for (const pos of POSITIONS) {
      if (parsed.assignments[pos]) currentAssignments[pos] = parsed.assignments[pos];
    }
    if (parsed.formation) currentFormation = parsed.formation;
    strongSide = parsed.strongSide;
    syncStrongSideButtons(strongSide);
    rerender();
  }

  function clearPlay() {
    currentAssignments = emptyAssignments();
    currentFormation = "twins";
    textInput.value = "";
    transcriptEl.textContent = "";
    statusEl.textContent = "";
    if (speech.listening) speech.stop();
    rerender();
  }

  document.addEventListener("themechange", rerender);

  drawBtn.addEventListener("click", () => applyPlayCall(textInput.value));
  clearBtn.addEventListener("click", () => clearPlay());

  textInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      applyPlayCall(textInput.value);
    }
  });

  const speech = createSpeechController({
    onInterim(text) {
      transcriptEl.textContent = text;
      textInput.value = text;
    },
    onFinal(text) {
      transcriptEl.textContent = text;
      textInput.value = text;
      applyPlayCall(text);
    },
    onStateChange(listening) {
      micBtn.classList.toggle("listening", listening);
      micLabel.textContent = listening ? "Stop Listening" : "Start Listening";
    },
    onError(err) {
      statusEl.textContent = `Mic error: ${err}`;
    },
  });

  if (!speech.supported) {
    micBtn.disabled = true;
    micLabel.textContent = "Voice not supported — use text below";
    statusEl.textContent = "This browser doesn't support the Web Speech API. Try Chrome, or type the play call above.";
  }

  micBtn.addEventListener("click", () => {
    if (speech.listening) {
      speech.stop();
    } else {
      statusEl.textContent = "";
      speech.start();
    }
  });

  // Draw an empty formation on load, and pre-fill the example.
  textInput.value =
    "The x receiver has a post, the y receiver has a 10 yard out, the s receiver has a flat route to the strong side and the z receiver has a fly";
  applyPlayCall(textInput.value);
});
