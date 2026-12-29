(() => {
  "use strict";

  const canvas = document.querySelector("#game-canvas");
  const context = canvas.getContext("2d");
  const scoreElement = document.querySelector("#score");

  const state = {
    width: 0,
    height: 0,
    pixelRatio: 1,
    elapsed: 0,
    score: 0,
    litter: [],
    lastSpawn: 0,
  };

  const litterTypes = [
    { color: "#f5c542", shape: "bottle" },
    { color: "#f47b55", shape: "can" },
    { color: "#f4f0dc", shape: "bag" },
  ];

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    state.width = bounds.width;
    state.height = bounds.height;
    state.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(state.width * state.pixelRatio);
    canvas.height = Math.round(state.height * state.pixelRatio);
    context.setTransform(state.pixelRatio, 0, 0, state.pixelRatio, 0, 0);
    seedLitter();
  }

  function seedLitter() {
    const count = Math.max(6, Math.floor(state.width / 90));
    state.litter = Array.from({ length: count }, (_, index) =>
      makeLitter(Math.random() * state.width, Math.random() * state.height, index * 0.5)
    );
  }

  function makeLitter(x, y, phase) {
    const type = litterTypes[Math.floor(Math.random() * litterTypes.length)];
    return {
      x,
      y,
      phase,
      drift: 8 + Math.random() * 14,
      size: 15 + Math.random() * 6,
      color: type.color,
      shape: type.shape,
    };
  }

  function update(deltaSeconds) {
    state.elapsed += deltaSeconds;
    for (const item of state.litter) {
      item.phase += deltaSeconds;
      item.x += Math.sin(item.phase * 1.4) * item.drift * deltaSeconds;
      item.y += (14 + item.drift * 0.35) * deltaSeconds;

      if (item.x < -item.size) item.x = state.width + item.size;
      if (item.x > state.width + item.size) item.x = -item.size;
      if (item.y > state.height + item.size) {
        item.y = -item.size;
        item.x = Math.random() * state.width;
      }
    }

    if (state.elapsed - state.lastSpawn > 6 && state.litter.length < 14) {
      state.litter.push(makeLitter(Math.random() * state.width, -24, Math.random() * 4));
      state.lastSpawn = state.elapsed;
    }
  }

  function draw() {
    const { width, height } = state;
    const water = context.createLinearGradient(0, 0, width, height);
    water.addColorStop(0, "#57c4c6");
    water.addColorStop(1, "#278b9d");
    context.fillStyle = water;
    context.fillRect(0, 0, width, height);

    drawShoreline();
    drawWaterDetails();
    for (const item of state.litter) drawLitter(item);
  }

  function drawShoreline() {
    const { width, height } = state;
    context.fillStyle = "#80b96d";
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(width * 0.2, 0);
    context.bezierCurveTo(width * 0.08, height * 0.28, width * 0.28, height * 0.45, width * 0.16, height * 0.68);
    context.bezierCurveTo(width * 0.1, height * 0.82, width * 0.25, height * 0.94, width * 0.2, height);
    context.lineTo(0, height);
    context.closePath();
    context.fill();

    context.fillStyle = "#9bc97b";
    context.beginPath();
    context.moveTo(width, 0);
    context.lineTo(width * 0.88, 0);
    context.bezierCurveTo(width * 0.97, height * 0.23, width * 0.78, height * 0.4, width * 0.87, height * 0.58);
    context.bezierCurveTo(width * 0.97, height * 0.78, width * 0.78, height * 0.87, width * 0.84, height);
    context.lineTo(width, height);
    context.closePath();
    context.fill();
  }

  function drawWaterDetails() {
    context.lineWidth = 2;
    for (let index = 0; index < 12; index += 1) {
      const x = ((index * 137 + state.elapsed * 16) % (state.width + 90)) - 45;
      const y = (index * 83 + 30) % state.height;
      context.strokeStyle = "rgb(222 255 242 / 22%)";
      context.beginPath();
      context.ellipse(x, y, 13 + (index % 3) * 5, 3, -0.12, 0, Math.PI * 2);
      context.stroke();
    }
  }

  function drawLitter(item) {
    context.save();
    context.translate(item.x, item.y + Math.sin(item.phase * 2) * 3);
    context.rotate(Math.sin(item.phase) * 0.16);
    context.fillStyle = "rgb(20 62 63 / 18%)";
    context.beginPath();
    context.ellipse(2, item.size * 0.7, item.size * 0.65, 4, 0, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = item.color;
    context.strokeStyle = "rgb(23 60 61 / 45%)";
    context.lineWidth = 1.5;
    context.beginPath();
    if (item.shape === "bottle") {
      context.roundRect(-item.size * 0.35, -item.size * 0.65, item.size * 0.7, item.size * 1.3, 5);
      context.fill();
      context.stroke();
      context.fillRect(-item.size * 0.17, -item.size * 0.83, item.size * 0.34, 4);
    } else if (item.shape === "can") {
      context.ellipse(0, -item.size * 0.5, item.size * 0.42, 4, 0, 0, Math.PI * 2);
      context.lineTo(item.size * 0.42, item.size * 0.5);
      context.ellipse(0, item.size * 0.5, item.size * 0.42, 4, 0, 0, Math.PI);
      context.closePath();
      context.fill();
      context.stroke();
    } else {
      context.moveTo(-item.size * 0.48, -item.size * 0.48);
      context.lineTo(item.size * 0.48, -item.size * 0.48);
      context.lineTo(item.size * 0.34, item.size * 0.48);
      context.lineTo(-item.size * 0.38, item.size * 0.48);
      context.closePath();
      context.fill();
      context.stroke();
      context.beginPath();
      context.moveTo(-item.size * 0.25, -item.size * 0.48);
      context.lineTo(-item.size * 0.12, -item.size * 0.75);
      context.moveTo(item.size * 0.25, -item.size * 0.48);
      context.lineTo(item.size * 0.12, -item.size * 0.75);
      context.stroke();
    }
    context.restore();
  }

  function collectLitter(event) {
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const hitIndex = state.litter.findIndex((item) => {
      const dx = item.x - x;
      const dy = item.y - y;
      return dx * dx + dy * dy < (item.size + 10) ** 2;
    });

    if (hitIndex !== -1) {
      state.litter.splice(hitIndex, 1);
      state.score += 1;
      scoreElement.textContent = String(state.score);
    }
  }

  let previousTime = 0;
  function gameLoop(timestamp) {
    const deltaSeconds = previousTime ? Math.min((timestamp - previousTime) / 1000, 0.05) : 0;
    previousTime = timestamp;
    update(deltaSeconds);
    draw();
    window.requestAnimationFrame(gameLoop);
  }

  canvas.addEventListener("pointerdown", collectLitter);
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
  window.requestAnimationFrame(gameLoop);
})();
