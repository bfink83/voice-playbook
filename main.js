// main.js
// Wires up the UI: mic button, text fallback, strong-side toggle, and
// triggers parsing + drawing.

document.addEventListener("DOMContentLoaded", () => {
  const micBtn = document.getElementById("micBtn");
  const micLabel = document.getElementById("micLabel");
  const textInput = document.getElementById("textInput");
  const drawBtn = document.getElementById("drawBtn");
  const transcriptEl = document.getElementById("transcript");
  const statusEl = document.getElementById("status");
  const svg = document.getElementById("field");
  const parsedOutput = document.getElementById("parsedOutput");
  const strongLeftBtn = document.getElementById("strongLeft");
  const strongRightBtn = document.getElementById("strongRight");

  let strongSide = "right";

  function setStrongSide(side) {
    strongSide = side;
    strongLeftBtn.classList.toggle("active", side === "left");
    strongRightBtn.classList.toggle("active", side === "right");
    runPipeline(textInput.value);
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

  function runPipeline(text) {
    if (!text || !text.trim()) return;
    const parsed = parsePlayCall(text, strongSide);
    renderPlay(svg, parsed);
    renderParsedOutput(parsed);
  }

  document.addEventListener("themechange", () => runPipeline(textInput.value));

  drawBtn.addEventListener("click", () => runPipeline(textInput.value));

  textInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      runPipeline(textInput.value);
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
      runPipeline(text);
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
  runPipeline(textInput.value);
});
