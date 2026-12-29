(() => {
  "use strict";

  const STORAGE_KEY = "river-cleaner-best-score";

  const GameState = Object.freeze({
    MENU: "menu",
    PLAYING: "playing",
    PAUSED: "paused",
    GAME_OVER: "gameover",
  });

  const TRASH_TYPES = [
    { kind: "bottle", color: "#38bdf8", accent: "#e0f2fe", radius: 15, points: 10, damage: 10 },
    { kind: "can", color: "#fb7185", accent: "#ffe4e6", radius: 13, points: 15, damage: 12 },
    { kind: "bag", color: "#e2e8f0", accent: "#94a3b8", radius: 17, points: 20, damage: 14 },
  ];

  class RiverCleanerEngine {
    constructor(canvas, ui) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.ui = ui;

      this.state = GameState.MENU;
      this.rafId = null;
      this.lastTimestamp = 0;

      // Logical viewport dimensions in CSS pixels
      this.width = 0;
      this.height = 0;
      this.bankWidth = 64;

      // Player boat
      this.player = {
        x: 0,
        y: 0,
        width: 48,
        height: 68,
        speed: 380,
      };

      // Input state
      this.keys = new Set();
      this.pointerActive = false;
      this.pointerX = 0;

      // Game metrics
      this.score = 0;
      this.bestScore = this.loadBestScore();
      this.health = 100;
      this.elapsed = 0;
      this.scrollOffset = 0;
      this.spawnTimer = 0;

      // Entities
      this.trash = [];
      this.particles = [];
      this.ripples = [];

      this.bindEvents();
      this.handleResize();
      this.seedRipples();
      this.syncHud();
      this.startLoop();
    }

    loadBestScore() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed = Number.parseInt(raw, 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      } catch {
        return 0;
      }
    }

    saveBestScore(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(value));
      } catch {
        // Ignore storage errors (private mode, sandboxed iframes, etc.)
      }
    }

    bindEvents() {
      window.addEventListener("resize", () => this.handleResize());

      window.addEventListener("keydown", (event) => {
        const key = event.key.toLowerCase();
        if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(key)) {
          event.preventDefault();
        }
        if (key === "p" || key === " ") {
          if (this.state === GameState.PLAYING) {
            this.pause();
          } else if (this.state === GameState.PAUSED) {
            this.resume();
          }
          return;
        }
        this.keys.add(key);
      });

      window.addEventListener("keyup", (event) => {
        this.keys.delete(event.key.toLowerCase());
      });

      // Pointer / touch steering
      const updatePointer = (clientX) => {
        const rect = this.canvas.getBoundingClientRect();
        this.pointerX = clientX - rect.left;
      };

      this.canvas.addEventListener("pointerdown", (event) => {
        if (this.state !== GameState.PLAYING) return;
        this.pointerActive = true;
        updatePointer(event.clientX);
        this.canvas.setPointerCapture(event.pointerId);
      });

      this.canvas.addEventListener("pointermove", (event) => {
        if (!this.pointerActive || this.state !== GameState.PLAYING) return;
        updatePointer(event.clientX);
      });

      const endPointer = () => {
        this.pointerActive = false;
      };
      this.canvas.addEventListener("pointerup", endPointer);
      this.canvas.addEventListener("pointercancel", endPointer);

      // UI buttons
      this.ui.startBtn.addEventListener("click", () => this.startGame());
      this.ui.pauseBtn.addEventListener("click", () => {
        if (this.state === GameState.PLAYING) this.pause();
      });
      this.ui.resumeBtn.addEventListener("click", () => this.resume());
      this.ui.restartFromPauseBtn.addEventListener("click", () => this.startGame());
      this.ui.restartBtn.addEventListener("click", () => this.startGame());
    }

    handleResize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.bankWidth = Math.max(28, Math.min(96, this.width * 0.1));

      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;

      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Keep player inside river bounds after resize
      if (this.player.x === 0 && this.player.y === 0) {
        this.player.x = this.width / 2;
      } else {
        this.player.x = this.clampToRiver(this.player.x, this.player.width / 2);
      }
      this.player.y = this.height - Math.max(92, this.height * 0.14);
    }

    clampToRiver(x, margin) {
      const minX = this.bankWidth + margin;
      const maxX = this.width - this.bankWidth - margin;
      return Math.max(minX, Math.min(maxX, x));
    }

    seedRipples() {
      this.ripples = [];
      for (let i = 0; i < 24; i += 1) {
        this.ripples.push({
          x: this.bankWidth + Math.random() * Math.max(40, this.width - this.bankWidth * 2),
          y: Math.random() * this.height,
          length: 22 + Math.random() * 34,
          speed: 70 + Math.random() * 80,
          alpha: 0.12 + Math.random() * 0.2,
        });
      }
    }

    startGame() {
      this.state = GameState.PLAYING;
      this.score = 0;
      this.health = 100;
      this.elapsed = 0;
      this.spawnTimer = 0.6;
      this.trash = [];
      this.particles = [];
      this.pointerActive = false;
      this.player.x = this.width / 2;
      this.player.y = this.height - Math.max(92, this.height * 0.14);

      this.ui.hud.classList.remove("hidden");
      this.ui.startOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameoverOverlay.classList.add("hidden");
      this.syncHud();
    }

    pause() {
      this.state = GameState.PAUSED;
      this.ui.pauseOverlay.classList.remove("hidden");
    }

    resume() {
      this.state = GameState.PLAYING;
      this.lastTimestamp = performance.now();
      this.ui.pauseOverlay.classList.add("hidden");
    }

    endGame() {
      this.state = GameState.GAME_OVER;
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        this.saveBestScore(this.bestScore);
      }
      this.ui.finalScore.textContent = String(this.score);
      this.ui.finalBest.textContent = String(this.bestScore);
      this.ui.gameoverOverlay.classList.remove("hidden");
      this.syncHud();
    }

    syncHud() {
      this.ui.scoreValue.textContent = String(this.score);
      this.ui.bestValue.textContent = String(this.bestScore);

      const clampedHealth = Math.max(0, Math.min(100, this.health));
      this.ui.healthFill.style.width = `${clampedHealth}%`;
      this.ui.healthFill.parentElement.setAttribute("aria-valuenow", String(Math.round(clampedHealth)));

      if (clampedHealth > 55) {
        this.ui.healthFill.style.background = "linear-gradient(90deg, #34d399, #6ee7b7)";
      } else if (clampedHealth > 25) {
        this.ui.healthFill.style.background = "linear-gradient(90deg, #f59e0b, #fde047)";
      } else {
        this.ui.healthFill.style.background = "linear-gradient(90deg, #ef4444, #fca5a5)";
      }
    }

    startLoop() {
      this.lastTimestamp = performance.now();
      const tick = (now) => {
        // Clamp delta time to avoid huge jumps when switching tabs
        const dt = Math.min(0.05, Math.max(0, (now - this.lastTimestamp) / 1000));
        this.lastTimestamp = now;

        this.update(dt);
        this.render();
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    }

    update(dt) {
      // Animate background river even on menu/gameover screens
      const currentSpeed = this.state === GameState.PAUSED ? 0 : 120 + Math.min(140, this.elapsed * 3.5);
      this.scrollOffset = (this.scrollOffset + currentSpeed * dt) % 80;

      if (this.state !== GameState.PAUSED) {
        this.updateRipples(dt, currentSpeed * 0.85);
      }

      if (this.state !== GameState.PLAYING) return;

      this.elapsed += dt;
      this.updatePlayer(dt);
      this.updateSpawner(dt);
      this.updateTrash(dt, currentSpeed);
      this.updateParticles(dt);
    }

    updateRipples(dt, baseSpeed) {
      for (const r of this.ripples) {
        r.y += (baseSpeed + r.speed * 0.35) * dt;
        if (r.y - r.length > this.height) {
          r.y = -r.length;
          r.x = this.bankWidth + Math.random() * Math.max(40, this.width - this.bankWidth * 2);
        }
      }
    }

    updatePlayer(dt) {
      let dir = 0;
      if (this.keys.has("arrowleft") || this.keys.has("a")) dir -= 1;
      if (this.keys.has("arrowright") || this.keys.has("d")) dir += 1;

      if (dir !== 0) {
        this.player.x += dir * this.player.speed * dt;
      } else if (this.pointerActive) {
        const diff = this.pointerX - this.player.x;
        const maxStep = this.player.speed * 1.4 * dt;
        this.player.x += Math.max(-maxStep, Math.min(maxStep, diff));
      }

      this.player.x = this.clampToRiver(this.player.x, this.player.width / 2);
    }

    updateSpawner(dt) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTrash();
        const interval = Math.max(0.45, 1.35 - this.elapsed * 0.015);
        this.spawnTimer = interval + Math.random() * 0.35;
      }
    }

    spawnTrash() {
      const template = TRASH_TYPES[Math.floor(Math.random() * TRASH_TYPES.length)];
      const margin = template.radius + 10;
      const x = this.bankWidth + margin + Math.random() * Math.max(20, this.width - (this.bankWidth + margin) * 2);

      this.trash.push({
        ...template,
        x,
        y: -template.radius - 10,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 2.2,
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: 12 + Math.random() * 18,
      });
    }

    updateTrash(dt, currentSpeed) {
      const collectRadius = this.player.width * 0.62;

      for (let i = this.trash.length - 1; i >= 0; i -= 1) {
        const item = this.trash[i];
        item.y += currentSpeed * dt;
        item.rotation += item.spin * dt;
        item.driftPhase += dt * 2.1;
        item.x = this.clampToRiver(
          item.x + Math.sin(item.driftPhase) * item.driftSpeed * dt,
          item.radius + 4
        );

        // Collision with player boat
        const dx = item.x - this.player.x;
        const dy = item.y - this.player.y;
        const dist = Math.hypot(dx, dy);

        if (dist <= collectRadius + item.radius * 0.7) {
          this.score += item.points;
          if (this.score > this.bestScore) {
            this.bestScore = this.score;
          }
          this.spawnCollectBurst(item.x, item.y, item.accent);
          this.trash.splice(i, 1);
          this.syncHud();
          continue;
        }

        // Missed trash flows past the bottom
        if (item.y - item.radius > this.height) {
          this.health = Math.max(0, this.health - item.damage);
          this.trash.splice(i, 1);
          this.syncHud();
          if (this.health <= 0) {
            this.endGame();
            return;
          }
        }
      }
    }

    spawnCollectBurst(x, y, color) {
      for (let i = 0; i < 8; i += 1) {
        const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.35;
        const speed = 55 + Math.random() * 75;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0.45,
          maxLife: 0.45,
          size: 3 + Math.random() * 3,
          color,
        });
      }
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
        }
      }
    }

    render() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);

      this.drawRiver(ctx);
      this.drawBanks(ctx);
      this.drawTrash(ctx);
      this.drawPlayer(ctx);
      this.drawParticles(ctx);
    }

    drawRiver(ctx) {
      const grad = ctx.createLinearGradient(this.bankWidth, 0, this.width - this.bankWidth, 0);
      grad.addColorStop(0, "#0e5a78");
      grad.addColorStop(0.5, "#0d7fa3");
      grad.addColorStop(1, "#0e5a78");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);

      // Animated current streaks
      ctx.save();
      ctx.lineCap = "round";
      for (const r of this.ripples) {
        ctx.strokeStyle = `rgba(210, 248, 255, ${r.alpha})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x, r.y + r.length);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawBanks(ctx) {
      // Grass banks
      ctx.fillStyle = "#2b6f3e";
      ctx.fillRect(0, 0, this.bankWidth, this.height);
      ctx.fillRect(this.width - this.bankWidth, 0, this.bankWidth, this.height);

      // Shoreline foam edge
      ctx.fillStyle = "#67b7d1";
      ctx.fillRect(this.bankWidth - 6, 0, 6, this.height);
      ctx.fillRect(this.width - this.bankWidth, 0, 6, this.height);

      // Scrolling bank shrubs for sense of motion
      ctx.fillStyle = "#3f8d50";
      const step = 80;
      for (let y = -step + this.scrollOffset; y < this.height + step; y += step) {
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.48, y, Math.min(20, this.bankWidth * 0.3), 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.48, y + 36, Math.min(18, this.bankWidth * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawTrash(ctx) {
      for (const item of this.trash) {
        ctx.save();
        ctx.translate(item.x, item.y);
        ctx.rotate(item.rotation);

        if (item.kind === "bottle") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.roundRect(-7, -14, 14, 24, 5);
          ctx.fill();
          ctx.fillStyle = item.accent;
          ctx.fillRect(-4, -18, 8, 5);
        } else if (item.kind === "can") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.roundRect(-8, -11, 16, 22, 4);
          ctx.fill();
          ctx.fillStyle = item.accent;
          ctx.fillRect(-8, -3, 16, 5);
        } else {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.arc(0, 2, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = item.accent;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(-5, -10, 4, Math.PI, 0);
          ctx.arc(5, -10, 4, Math.PI, 0);
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    drawPlayer(ctx) {
      const { x, y, width, height } = this.player;
      ctx.save();
      ctx.translate(x, y);

      // Boat wake
      ctx.strokeStyle = "rgba(224, 248, 255, 0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-width * 0.35, height * 0.42);
      ctx.lineTo(-width * 0.65, height * 0.78);
      ctx.moveTo(width * 0.35, height * 0.42);
      ctx.lineTo(width * 0.65, height * 0.78);
      ctx.stroke();

      // Hull
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.moveTo(0, -height / 2);
      ctx.quadraticCurveTo(width / 2, -height * 0.08, width * 0.4, height / 2);
      ctx.lineTo(-width * 0.4, height / 2);
      ctx.quadraticCurveTo(-width / 2, -height * 0.08, 0, -height / 2);
      ctx.closePath();
      ctx.fill();

      // Deck & scoop net
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.roundRect(-width * 0.28, -height * 0.14, width * 0.56, height * 0.48, 8);
      ctx.fill();

      ctx.fillStyle = "#0ea5e9";
      ctx.beginPath();
      ctx.roundRect(-width * 0.2, -height * 0.08, width * 0.4, height * 0.18, 5);
      ctx.fill();

      ctx.restore();
    }

    drawParticles(ctx) {
      for (const p of this.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  const ui = {
    hud: document.getElementById("hud"),
    scoreValue: document.getElementById("score-value"),
    bestValue: document.getElementById("best-value"),
    healthFill: document.getElementById("health-fill"),
    startOverlay: document.getElementById("start-overlay"),
    pauseOverlay: document.getElementById("pause-overlay"),
    gameoverOverlay: document.getElementById("gameover-overlay"),
    finalScore: document.getElementById("final-score"),
    finalBest: document.getElementById("final-best"),
    startBtn: document.getElementById("start-btn"),
    pauseBtn: document.getElementById("pause-btn"),
    resumeBtn: document.getElementById("resume-btn"),
    restartFromPauseBtn: document.getElementById("restart-from-pause-btn"),
    restartBtn: document.getElementById("restart-btn"),
  };

  const canvas = document.getElementById("game-canvas");
  new RiverCleanerEngine(canvas, ui);
})();
