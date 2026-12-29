(() => {
  "use strict";

  const STORAGE_KEY = "river-cleaner-stats-v1";
  const SETTINGS_KEY = "river-cleaner-settings-v1";

  const GameState = Object.freeze({
    MENU: "menu",
    PLAYING: "playing",
    PAUSED: "paused",
    GAME_OVER: "gameover",
  });

  const DIFFICULTY_CONFIG = {
    easy: { baseSpeed: 105, spawnMin: 0.65, spawnBase: 1.6, damageScale: 0.75 },
    normal: { baseSpeed: 125, spawnMin: 0.45, spawnBase: 1.35, damageScale: 1 },
    hard: { baseSpeed: 155, spawnMin: 0.34, spawnBase: 1.05, damageScale: 1.25 },
  };

  const LEVELS = [
    { level: 1, name: "Clear Creek", requiredScore: 0 },
    { level: 2, name: "Willow Bend", requiredScore: 100 },
    { level: 3, name: "Lotus Basin", requiredScore: 250 },
    { level: 4, name: "Rapid Run", requiredScore: 450 },
    { level: 5, name: "Emerald Delta", requiredScore: 700 },
    { level: 6, name: "Ocean Gate", requiredScore: 1000 },
  ];

  const TRASH_TYPES = [
    { kind: "bottle", color: "#38bdf8", accent: "#e0f2fe", radius: 15, points: 10, coins: 2, damage: 10 },
    { kind: "can", color: "#fb7185", accent: "#ffe4e6", radius: 13, points: 15, coins: 3, damage: 12 },
    { kind: "bag", color: "#e2e8f0", accent: "#94a3b8", radius: 17, points: 20, coins: 4, damage: 14 },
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

      // Persistent stats & settings
      this.stats = this.loadStats();
      this.settings = this.loadSettings();

      // Current run metrics
      this.score = 0;
      this.health = 100;
      this.collectedThisRun = 0;
      this.missedThisRun = 0;
      this.coinsThisRun = 0;
      this.wasteRun = { bottle: 0, can: 0, bag: 0 };
      this.elapsed = 0;
      this.scrollOffset = 0;
      this.waveTime = 0;
      this.spawnTimer = 0;

      // Entities & animated river background props
      this.trash = [];
      this.particles = [];
      this.ripples = [];
      this.glints = [];
      this.lilyPads = [];

      this.applySettingsToUi();
      this.bindEvents();
      this.handleResize();
      this.seedBackgroundProps();
      this.syncHud();
      this.syncDashboard();
      this.startLoop();
    }

    loadStats() {
      const defaults = {
        playerName: "River Guardian",
        bestScore: 0,
        totalScore: 0,
        coins: 0,
        gamesPlayed: 0,
        trashCollected: 0,
        totalMissed: 0,
        lastScore: 0,
        waste: { bottle: 0, can: 0, bag: 0 },
      };
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        const waste = parsed.waste || {};
        return {
          playerName: typeof parsed.playerName === "string" && parsed.playerName.trim() ? parsed.playerName.trim() : defaults.playerName,
          bestScore: Number(parsed.bestScore) || 0,
          totalScore: Number(parsed.totalScore) || 0,
          coins: Number(parsed.coins) || 0,
          gamesPlayed: Number(parsed.gamesPlayed) || 0,
          trashCollected: Number(parsed.trashCollected) || 0,
          totalMissed: Number(parsed.totalMissed) || 0,
          lastScore: Number(parsed.lastScore) || 0,
          waste: {
            bottle: Number(waste.bottle) || 0,
            can: Number(waste.can) || 0,
            bag: Number(waste.bag) || 0,
          },
        };
      } catch {
        return defaults;
      }
    }

    saveStats() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.stats));
      } catch {
        // Ignore storage errors
      }
    }

    loadSettings() {
      const defaults = { difficulty: "normal", sound: true, particles: true };
      try {
        const raw = window.localStorage.getItem(SETTINGS_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        return {
          difficulty: DIFFICULTY_CONFIG[parsed.difficulty] ? parsed.difficulty : "normal",
          sound: parsed.sound !== false,
          particles: parsed.particles !== false,
        };
      } catch {
        return defaults;
      }
    }

    saveSettings() {
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      } catch {
        // Ignore storage errors
      }
    }

    applySettingsToUi() {
      this.ui.difficultySelect.value = this.settings.difficulty;
      this.ui.soundToggle.checked = this.settings.sound;
      this.ui.particlesToggle.checked = this.settings.particles;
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

      // Main menu buttons
      this.ui.startBtn.addEventListener("click", () => this.startGame());
      this.ui.dashboardBtn.addEventListener("click", () => {
        this.syncDashboard();
        this.openModal(this.ui.dashboardOverlay);
      });
      this.ui.instructionsBtn.addEventListener("click", () => this.openModal(this.ui.instructionsOverlay));
      this.ui.settingsBtn.addEventListener("click", () => {
        this.applySettingsToUi();
        this.openModal(this.ui.settingsOverlay);
      });
      this.ui.exitBtn.addEventListener("click", () => this.openModal(this.ui.exitOverlay));

      // Modal close buttons
      this.ui.closeDashboardBtn.addEventListener("click", () => this.showMainMenu());
      this.ui.playerNameInput.addEventListener("input", () => {
        const cleaned = this.ui.playerNameInput.value.trim();
        this.stats.playerName = cleaned || "River Guardian";
        this.saveStats();
        this.updateAvatarInitials();
      });
      this.ui.closeInstructionsBtn.addEventListener("click", () => this.showMainMenu());
      this.ui.closeSettingsBtn.addEventListener("click", () => {
        this.settings.difficulty = this.ui.difficultySelect.value;
        this.settings.sound = this.ui.soundToggle.checked;
        this.settings.particles = this.ui.particlesToggle.checked;
        this.saveSettings();
        this.showMainMenu();
      });
      this.ui.cancelExitBtn.addEventListener("click", () => this.showMainMenu());

      // In-game HUD & overlay buttons
      this.ui.pauseBtn.addEventListener("click", () => {
        if (this.state === GameState.PLAYING) this.pause();
      });
      this.ui.resumeBtn.addEventListener("click", () => this.resume());
      this.ui.restartFromPauseBtn.addEventListener("click", () => this.startGame());
      this.ui.menuFromPauseBtn.addEventListener("click", () => this.returnToMenu());
      this.ui.restartBtn.addEventListener("click", () => this.startGame());
      this.ui.menuFromGameoverBtn.addEventListener("click", () => this.returnToMenu());
    }

    hideAllOverlays() {
      this.ui.startOverlay.classList.add("hidden");
      this.ui.dashboardOverlay.classList.add("hidden");
      this.ui.instructionsOverlay.classList.add("hidden");
      this.ui.settingsOverlay.classList.add("hidden");
      this.ui.exitOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameoverOverlay.classList.add("hidden");
    }

    openModal(modalEl) {
      this.hideAllOverlays();
      modalEl.classList.remove("hidden");
    }

    showMainMenu() {
      this.hideAllOverlays();
      this.ui.startOverlay.classList.remove("hidden");
    }

    returnToMenu() {
      this.state = GameState.MENU;
      this.trash = [];
      this.particles = [];
      this.ui.hud.classList.add("hidden");
      this.showMainMenu();
    }

    handleResize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.bankWidth = Math.max(28, Math.min(110, this.width * 0.11));

      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;

      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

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

    seedBackgroundProps() {
      const riverSpan = Math.max(60, this.width - this.bankWidth * 2);

      this.ripples = [];
      for (let i = 0; i < 28; i += 1) {
        this.ripples.push({
          x: this.bankWidth + Math.random() * riverSpan,
          y: Math.random() * this.height,
          length: 26 + Math.random() * 44,
          speed: 55 + Math.random() * 80,
          alpha: 0.1 + Math.random() * 0.22,
        });
      }

      this.glints = [];
      for (let i = 0; i < 18; i += 1) {
        this.glints.push({
          x: this.bankWidth + Math.random() * riverSpan,
          y: Math.random() * this.height,
          radius: 1.5 + Math.random() * 2.5,
          phase: Math.random() * Math.PI * 2,
          speed: 30 + Math.random() * 30,
        });
      }

      this.lilyPads = [];
      for (let i = 0; i < 7; i += 1) {
        const onLeft = i % 2 === 0;
        const offset = 18 + Math.random() * Math.min(54, riverSpan * 0.2);
        this.lilyPads.push({
          x: onLeft ? this.bankWidth + offset : this.width - this.bankWidth - offset,
          y: Math.random() * this.height,
          radius: 12 + Math.random() * 9,
          rotation: Math.random() * Math.PI * 2,
          hasFlower: Math.random() > 0.45,
          onLeft,
          offset,
        });
      }
    }

    startGame() {
      this.state = GameState.PLAYING;
      this.score = 0;
      this.health = 100;
      this.collectedThisRun = 0;
      this.missedThisRun = 0;
      this.coinsThisRun = 0;
      this.wasteRun = { bottle: 0, can: 0, bag: 0 };
      this.elapsed = 0;
      this.spawnTimer = 0.6;
      this.trash = [];
      this.particles = [];
      this.pointerActive = false;
      this.player.x = this.width / 2;
      this.player.y = this.height - Math.max(92, this.height * 0.14);

      this.hideAllOverlays();
      this.ui.hud.classList.remove("hidden");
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
      this.stats.gamesPlayed += 1;
      this.stats.totalScore += this.score;
      this.stats.coins += this.coinsThisRun;
      this.stats.trashCollected += this.collectedThisRun;
      this.stats.totalMissed += this.missedThisRun;
      this.stats.waste.bottle += this.wasteRun.bottle;
      this.stats.waste.can += this.wasteRun.can;
      this.stats.waste.bag += this.wasteRun.bag;
      this.stats.lastScore = this.score;
      if (this.score > this.stats.bestScore) {
        this.stats.bestScore = this.score;
      }
      this.saveStats();

      this.ui.finalScore.textContent = String(this.score);
      this.ui.finalBest.textContent = String(this.stats.bestScore);
      this.ui.gameoverOverlay.classList.remove("hidden");
      this.syncHud();
      this.syncDashboard();
    }

    updateAvatarInitials() {
      const words = (this.stats.playerName || "RC").trim().split(/\s+/);
      const initials = words.length >= 2
        ? (words[0][0] + words[1][0]).toUpperCase()
        : words[0].slice(0, 2).toUpperCase();
      this.ui.dashAvatar.textContent = initials || "RC";
    }

    getRank(level) {
      if (level >= 6) return "Ocean Hero";
      if (level >= 5) return "Delta Master";
      if (level >= 4) return "River Captain";
      if (level >= 3) return "Stream Keeper";
      if (level >= 2) return "Eco Scout";
      return "Rookie";
    }

    syncDashboard() {
      const liveTotalScore = this.stats.totalScore + (this.state === GameState.PLAYING ? this.score : 0);
      const liveCoins = this.stats.coins + (this.state === GameState.PLAYING ? this.coinsThisRun : 0);
      const liveTrash = this.stats.trashCollected + (this.state === GameState.PLAYING ? this.collectedThisRun : 0);
      const liveMissed = this.stats.totalMissed + (this.state === GameState.PLAYING ? this.missedThisRun : 0);
      const totalSeen = liveTrash + liveMissed;
      const safetyPct = totalSeen > 0 ? Math.round((liveTrash / totalSeen) * 100) : 100;

      const unlocked = LEVELS.filter((lvl) => liveTotalScore >= lvl.requiredScore);
      const currentLevel = unlocked[unlocked.length - 1] || LEVELS[0];
      const nextLevel = LEVELS.find((lvl) => lvl.level === currentLevel.level + 1);

      let progressPct = 100;
      let progressLabel = `Max Level ${currentLevel.level} • ${currentLevel.name}`;
      if (nextLevel) {
        const span = nextLevel.requiredScore - currentLevel.requiredScore;
        const gained = Math.max(0, liveTotalScore - currentLevel.requiredScore);
        progressPct = Math.min(100, Math.round((gained / span) * 100));
        progressLabel = `Level ${currentLevel.level} • ${progressPct}% to Level ${nextLevel.level}`;
      }

      this.ui.playerNameInput.value = this.stats.playerName;
      this.updateAvatarInitials();
      this.ui.dashRank.textContent = this.getRank(currentLevel.level);
      this.ui.dashProgressLabel.textContent = progressLabel;
      this.ui.dashProgressFill.style.width = `${progressPct}%`;
      this.ui.dashGamesInline.textContent = `${this.stats.gamesPlayed} ${this.stats.gamesPlayed === 1 ? "run" : "runs"}`;

      this.ui.dashTotalScore.textContent = String(liveTotalScore);
      this.ui.dashBest.textContent = String(Math.max(this.stats.bestScore, this.score));
      this.ui.dashCoins.textContent = String(liveCoins);
      this.ui.dashTrash.textContent = String(liveTrash);
      this.ui.dashWasteBreakdown.textContent =
        `${this.stats.waste.bottle} bottles • ${this.stats.waste.can} cans • ${this.stats.waste.bag} bags`;
      this.ui.dashSafety.textContent = `${safetyPct}%`;
      this.ui.dashSafetyFill.style.width = `${safetyPct}%`;

      this.ui.dashLevelsCount.textContent = `${unlocked.length} / ${LEVELS.length} Unlocked`;
      this.ui.dashLevelsGrid.innerHTML = LEVELS.map((lvl) => {
        const isUnlocked = liveTotalScore >= lvl.requiredScore;
        const statusText = isUnlocked ? lvl.name : `${lvl.requiredScore} pts`;
        return `<div class="level-chip ${isUnlocked ? "unlocked" : ""}"><strong>Lv.${lvl.level}</strong><span>${statusText}</span></div>`;
      }).join("");
    }

    syncHud() {
      this.ui.scoreValue.textContent = String(this.score);
      this.ui.bestValue.textContent = String(Math.max(this.stats.bestScore, this.score));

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
        const dt = Math.min(0.05, Math.max(0, (now - this.lastTimestamp) / 1000));
        this.lastTimestamp = now;

        this.update(dt);
        this.render();
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    }

    update(dt) {
      const diff = DIFFICULTY_CONFIG[this.settings.difficulty] || DIFFICULTY_CONFIG.normal;
      const baseFlow = this.state === GameState.PLAYING ? diff.baseSpeed + Math.min(140, this.elapsed * 3.5) : 78;
      const currentSpeed = this.state === GameState.PAUSED ? 0 : baseFlow;

      this.scrollOffset = (this.scrollOffset + currentSpeed * dt) % 90;
      if (this.state !== GameState.PAUSED) {
        this.waveTime += dt;
        this.updateBackgroundProps(dt, currentSpeed);
      }

      if (this.state !== GameState.PLAYING) return;

      this.elapsed += dt;
      this.updatePlayer(dt);
      this.updateSpawner(dt, diff);
      this.updateTrash(dt, currentSpeed, diff);
      this.updateParticles(dt);
    }

    updateBackgroundProps(dt, baseSpeed) {
      const riverSpan = Math.max(60, this.width - this.bankWidth * 2);

      for (const r of this.ripples) {
        r.y += (baseSpeed * 0.8 + r.speed * 0.3) * dt;
        if (r.y - r.length > this.height) {
          r.y = -r.length;
          r.x = this.bankWidth + Math.random() * riverSpan;
        }
      }

      for (const g of this.glints) {
        g.phase += dt * 2.6;
        g.y += (baseSpeed * 0.55 + g.speed * 0.25) * dt;
        if (g.y > this.height + 10) {
          g.y = -10;
          g.x = this.bankWidth + Math.random() * riverSpan;
        }
      }

      for (const pad of this.lilyPads) {
        pad.y += baseSpeed * 0.42 * dt;
        pad.rotation += dt * 0.12;
        pad.x = pad.onLeft ? this.bankWidth + pad.offset : this.width - this.bankWidth - pad.offset;
        if (pad.y - pad.radius > this.height) {
          pad.y = -pad.radius - Math.random() * 60;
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

    updateSpawner(dt, diff) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTrash();
        const interval = Math.max(diff.spawnMin, diff.spawnBase - this.elapsed * 0.015);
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

    updateTrash(dt, currentSpeed, diff) {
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

        const dx = item.x - this.player.x;
        const dy = item.y - this.player.y;
        const dist = Math.hypot(dx, dy);

        if (dist <= collectRadius + item.radius * 0.7) {
          this.score += item.points;
          this.coinsThisRun += item.coins;
          this.collectedThisRun += 1;
          if (this.wasteRun[item.kind] !== undefined) {
            this.wasteRun[item.kind] += 1;
          }
          if (this.settings.particles) {
            this.spawnCollectBurst(item.x, item.y, item.accent);
          }
          this.trash.splice(i, 1);
          this.syncHud();
          continue;
        }

        if (item.y - item.radius > this.height) {
          this.missedThisRun += 1;
          this.health = Math.max(0, this.health - item.damage * diff.damageScale);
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
      this.drawLilyPads(ctx);
      this.drawBanks(ctx);

      if (this.state === GameState.PLAYING || this.state === GameState.PAUSED || this.state === GameState.GAME_OVER) {
        this.drawTrash(ctx);
        this.drawPlayer(ctx);
        this.drawParticles(ctx);
      } else {
        // Gentle drifting boat silhouette on the menu screen
        this.drawMenuBoat(ctx);
      }
    }

    drawRiver(ctx) {
      const grad = ctx.createLinearGradient(this.bankWidth, 0, this.width - this.bankWidth, 0);
      grad.addColorStop(0, "#0b4f6c");
      grad.addColorStop(0.28, "#0e7fa3");
      grad.addColorStop(0.5, "#159ec2");
      grad.addColorStop(0.72, "#0e7fa3");
      grad.addColorStop(1, "#0b4f6c");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);

      // Soft horizontal wave bands
      ctx.save();
      ctx.strokeStyle = "rgba(186, 242, 255, 0.14)";
      ctx.lineWidth = 3;
      const bandGap = 90;
      for (let y = -bandGap + this.scrollOffset; y < this.height + bandGap; y += bandGap) {
        ctx.beginPath();
        for (let x = this.bankWidth; x <= this.width - this.bankWidth; x += 28) {
          const waveY = y + Math.sin(x * 0.018 + this.waveTime * 2.2) * 8;
          if (x === this.bankWidth) ctx.moveTo(x, waveY);
          else ctx.lineTo(x, waveY);
        }
        ctx.stroke();
      }

      // Vertical current streaks
      ctx.lineCap = "round";
      for (const r of this.ripples) {
        ctx.strokeStyle = `rgba(218, 250, 255, ${r.alpha})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x, r.y + r.length);
        ctx.stroke();
      }

      // Sunlight glints
      for (const g of this.glints) {
        const pulse = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(g.phase));
        ctx.fillStyle = `rgba(255, 255, 255, ${pulse})`;
        ctx.beginPath();
        ctx.arc(g.x, g.y, g.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawLilyPads(ctx) {
      for (const pad of this.lilyPads) {
        ctx.save();
        ctx.translate(pad.x, pad.y);
        ctx.rotate(pad.rotation);
        ctx.fillStyle = "#22a06b";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, pad.radius, 0.22, Math.PI * 2 - 0.22);
        ctx.closePath();
        ctx.fill();

        if (pad.hasFlower) {
          ctx.fillStyle = "#fbcfe8";
          ctx.beginPath();
          ctx.arc(0, 0, pad.radius * 0.32, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(0, 0, pad.radius * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawBanks(ctx) {
      // Grass banks
      ctx.fillStyle = "#246638";
      ctx.fillRect(0, 0, this.bankWidth, this.height);
      ctx.fillRect(this.width - this.bankWidth, 0, this.bankWidth, this.height);

      // Shoreline foam edge
      ctx.fillStyle = "rgba(186, 238, 252, 0.55)";
      ctx.fillRect(this.bankWidth - 5, 0, 5, this.height);
      ctx.fillRect(this.width - this.bankWidth, 0, 5, this.height);

      // Scrolling bushes & trees along banks
      const step = 90;
      for (let y = -step + this.scrollOffset; y < this.height + step; y += step) {
        const sway = Math.sin(this.waveTime * 1.6 + y * 0.02) * 2;
        ctx.fillStyle = "#3a8f50";
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.45 + sway, y, Math.min(22, this.bankWidth * 0.32), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#4caf64";
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.38 + sway, y - 4, Math.min(13, this.bankWidth * 0.2), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#3a8f50";
        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.45 - sway, y + 40, Math.min(20, this.bankWidth * 0.3), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#4caf64";
        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.38 - sway, y + 36, Math.min(12, this.bankWidth * 0.18), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawMenuBoat(ctx) {
      const bobX = this.width * 0.5 + Math.sin(this.waveTime * 0.9) * Math.min(90, this.width * 0.12);
      const bobY = this.height * 0.86 + Math.cos(this.waveTime * 1.6) * 5;
      this.drawBoatSprite(ctx, bobX, bobY, 46, 66);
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
      this.drawBoatSprite(ctx, this.player.x, this.player.y, this.player.width, this.player.height);
    }

    drawBoatSprite(ctx, x, y, width, height) {
      ctx.save();
      ctx.translate(x, y);

      // Boat wake
      ctx.strokeStyle = "rgba(224, 248, 255, 0.4)";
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

      // Deck & cabin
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
    dashboardOverlay: document.getElementById("dashboard-overlay"),
    instructionsOverlay: document.getElementById("instructions-overlay"),
    settingsOverlay: document.getElementById("settings-overlay"),
    exitOverlay: document.getElementById("exit-overlay"),
    pauseOverlay: document.getElementById("pause-overlay"),
    gameoverOverlay: document.getElementById("gameover-overlay"),
    finalScore: document.getElementById("final-score"),
    finalBest: document.getElementById("final-best"),
    dashAvatar: document.getElementById("dash-avatar"),
    playerNameInput: document.getElementById("player-name-input"),
    dashRank: document.getElementById("dash-rank"),
    dashProgressLabel: document.getElementById("dash-progress-label"),
    dashProgressFill: document.getElementById("dash-progress-fill"),
    dashGamesInline: document.getElementById("dash-games-inline"),
    dashTotalScore: document.getElementById("dash-total-score"),
    dashBest: document.getElementById("dash-best"),
    dashCoins: document.getElementById("dash-coins"),
    dashTrash: document.getElementById("dash-trash"),
    dashWasteBreakdown: document.getElementById("dash-waste-breakdown"),
    dashSafety: document.getElementById("dash-safety"),
    dashSafetyFill: document.getElementById("dash-safety-fill"),
    dashLevelsCount: document.getElementById("dash-levels-count"),
    dashLevelsGrid: document.getElementById("dash-levels-grid"),
    difficultySelect: document.getElementById("difficulty-select"),
    soundToggle: document.getElementById("sound-toggle"),
    particlesToggle: document.getElementById("particles-toggle"),
    startBtn: document.getElementById("start-btn"),
    dashboardBtn: document.getElementById("dashboard-btn"),
    instructionsBtn: document.getElementById("instructions-btn"),
    settingsBtn: document.getElementById("settings-btn"),
    exitBtn: document.getElementById("exit-btn"),
    closeDashboardBtn: document.getElementById("close-dashboard-btn"),
    closeInstructionsBtn: document.getElementById("close-instructions-btn"),
    closeSettingsBtn: document.getElementById("close-settings-btn"),
    cancelExitBtn: document.getElementById("cancel-exit-btn"),
    pauseBtn: document.getElementById("pause-btn"),
    resumeBtn: document.getElementById("resume-btn"),
    restartFromPauseBtn: document.getElementById("restart-from-pause-btn"),
    menuFromPauseBtn: document.getElementById("menu-from-pause-btn"),
    restartBtn: document.getElementById("restart-btn"),
    menuFromGameoverBtn: document.getElementById("menu-from-gameover-btn"),
  };

  const canvas = document.getElementById("game-canvas");
  new RiverCleanerEngine(canvas, ui);
})();
