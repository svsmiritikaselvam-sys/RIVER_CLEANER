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

  const MISSIONS = [
    { id: "clean-sweep", title: "Clean Sweep", goal: 12, time: 60, maxDisturb: 1, bonusScore: 60, bonusCoins: 20 },
    { id: "wildlife-guard", title: "Wildlife Guardian", goal: 15, time: 65, maxDisturb: 0, bonusScore: 100, bonusCoins: 35 },
    { id: "rapid-rescue", title: "Rapid Rescue", goal: 18, time: 50, maxDisturb: 1, bonusScore: 120, bonusCoins: 40 },
  ];

  const POWERUP_TYPES = [
    { kind: "clean", color: "#22d3ee", label: "CLEAN+", symbol: "✦", duration: 6 },
    { kind: "speed", color: "#facc15", label: "SPEED+", symbol: "⚡", duration: 6 },
    { kind: "shield", color: "#34d399", label: "SHIELD", symbol: "⬟", duration: 7 },
    { kind: "coins", color: "#fbbf24", label: "+15 COINS", symbol: "●", duration: 0 },
  ];

  const TRASH_TYPES = [
    { kind: "bottle", color: "#38bdf8", accent: "#e0f2fe", radius: 15, points: 10, coins: 2, damage: 10 },
    { kind: "can", color: "#fb7185", accent: "#ffe4e6", radius: 13, points: 15, coins: 3, damage: 12 },
    { kind: "bag", color: "#e2e8f0", accent: "#94a3b8", radius: 17, points: 20, coins: 4, damage: 14 },
    { kind: "wrapper", color: "#fbbf24", accent: "#fef3c7", radius: 12, points: 12, coins: 2, damage: 8 },
    { kind: "cup", color: "#f8fafc", accent: "#ef4444", radius: 14, points: 14, coins: 3, damage: 10 },
    { kind: "tire", color: "#334155", accent: "#94a3b8", radius: 19, points: 25, coins: 5, damage: 16 },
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

      // Player boat & animated river-cleaner character
      this.player = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        tilt: 0,
        width: 52,
        height: 74,
        maxSpeed: 420,
        accel: 2400,
        friction: 11,
        animPhase: 0,
        scoopTimer: 0,
        scoopAngle: -Math.PI / 2,
      };

      // Input state
      this.keys = new Set();
      this.pointerActive = false;
      this.pointerX = 0;
      this.pointerY = 0;

      // Persistent stats & settings
      this.stats = this.loadStats();
      this.settings = this.loadSettings();

      // Current run metrics
      this.score = 0;
      this.health = 100;
      this.timeLeft = 60;
      this.missionGoal = 15;
      this.isTutorial = false;
      this.gameMode = "normal";
      this.missionIndex = 0;
      this.activeMission = MISSIONS[0];
      this.tutorialLane = 0;
      this.collectedThisRun = 0;
      this.missedThisRun = 0;
      this.coinsThisRun = 0;
      this.disturbedThisRun = 0;
      this.penaltiesThisRun = 0;
      this.safeStreak = 0;
      this.wasteRun = { bottle: 0, can: 0, bag: 0 };
      this.elapsed = 0;
      this.scrollOffset = 0;
      this.waveTime = 0;
      this.spawnTimer = 0;

      // Entities & animated river background props
      this.trash = [];
      this.particles = [];
      this.popups = [];
      this.ripples = [];
      this.glints = [];
      this.lilyPads = [];
      this.rocks = [];
      this.bridges = [];
      this.butterflies = [];
      this.bankFlowers = [];
      this.animals = [];
      this.logs = [];
      this.pollutionZones = [];
      this.currentZones = [];
      this.powerups = [];
      this.powerupTimer = 7;
      this.boosts = { clean: 0, speed: 0, shield: 0 };

      // Cleaning tool (scoop pulse) state & Web Audio context
      this.pulse = {
        active: false,
        x: 0,
        y: 0,
        radius: 0,
        maxRadius: 155,
        timer: 0,
        duration: 0.38,
        cooldown: 0,
        maxCooldown: 1.4,
        charges: 5,
      };
      this.audioCtx = null;
      this.riverNoiseStarted = false;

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
        completedMissions: 0,
        completedModes: [],
        trashCollected: 0,
        totalMissed: 0,
        totalDisturbed: 0,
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
          completedMissions: Number(parsed.completedMissions) || 0,
          completedModes: Array.isArray(parsed.completedModes) ? parsed.completedModes : [],
          trashCollected: Number(parsed.trashCollected) || 0,
          totalMissed: Number(parsed.totalMissed) || 0,
          totalDisturbed: Number(parsed.totalDisturbed) || 0,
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
        if (key === "e" || key === "f") {
          if (this.state === GameState.PLAYING) {
            this.triggerCleanPulse();
          }
          return;
        }
        this.keys.add(key);
      });

      window.addEventListener("keyup", (event) => {
        this.keys.delete(event.key.toLowerCase());
      });

      window.addEventListener("blur", () => {
        this.keys.clear();
        this.pointerActive = false;
      });

      // Pointer / touch steering (X and Y)
      const updatePointer = (clientX, clientY) => {
        const rect = this.canvas.getBoundingClientRect();
        this.pointerX = clientX - rect.left;
        this.pointerY = clientY - rect.top;
      };

      this.canvas.addEventListener("pointerdown", (event) => {
        if (this.state !== GameState.PLAYING) return;
        this.pointerActive = true;
        updatePointer(event.clientX, event.clientY);
        this.canvas.setPointerCapture(event.pointerId);
      });

      this.canvas.addEventListener("pointermove", (event) => {
        if (!this.pointerActive || this.state !== GameState.PLAYING) return;
        updatePointer(event.clientX, event.clientY);
      });

      const endPointer = () => {
        this.pointerActive = false;
      };
      this.canvas.addEventListener("pointerup", endPointer);
      this.canvas.addEventListener("pointercancel", endPointer);

      // Main menu buttons
      this.ui.startBtn.addEventListener("click", () => this.startGame("normal"));
      this.ui.tutorialBtn.addEventListener("click", () => this.startGame("tutorial"));
      this.ui.pollutedBtn.addEventListener("click", () => this.startGame("polluted"));
      this.ui.heavyBtn.addEventListener("click", () => this.startGame("heavy"));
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
      this.ui.restartFromPauseBtn.addEventListener("click", () => this.startGame(this.gameMode));
      this.ui.menuFromPauseBtn.addEventListener("click", () => this.returnToMenu());
      this.ui.restartBtn.addEventListener("click", () => this.startGame(this.gameMode));
      this.ui.menuFromGameoverBtn.addEventListener("click", () => this.returnToMenu());
      this.ui.nextLevelBtn.addEventListener("click", () => this.startNextLevel());
      this.ui.restartFromCompleteBtn.addEventListener("click", () => this.startGame(this.gameMode));
      this.ui.menuFromCompleteBtn.addEventListener("click", () => this.returnToMenu());
    }

    hideAllOverlays() {
      this.ui.startOverlay.classList.add("hidden");
      this.ui.dashboardOverlay.classList.add("hidden");
      this.ui.instructionsOverlay.classList.add("hidden");
      this.ui.settingsOverlay.classList.add("hidden");
      this.ui.exitOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameoverOverlay.classList.add("hidden");
      this.ui.completeOverlay.classList.add("hidden");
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

    clampVertical(y, margin) {
      const minY = Math.max(88, margin + 62);
      const maxY = this.height - margin - 14;
      return Math.max(minY, Math.min(maxY, y));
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
      for (let i = 0; i < 8; i += 1) {
        const onLeft = i % 2 === 0;
        const offset = 18 + Math.random() * Math.min(58, riverSpan * 0.22);
        this.lilyPads.push({
          x: onLeft ? this.bankWidth + offset : this.width - this.bankWidth - offset,
          y: Math.random() * this.height,
          radius: 11 + Math.random() * 9,
          rotation: Math.random() * Math.PI * 2,
          hasFlower: Math.random() > 0.4,
          flowerColor: i % 3 === 0 ? "#fde047" : "#fbcfe8",
          onLeft,
          offset,
        });
      }

      // Shoreline mossy rocks with water foam
      this.rocks = [];
      for (let i = 0; i < 10; i += 1) {
        const onLeft = i % 2 === 0;
        const radius = 12 + Math.random() * 14;
        const edgeOffset = Math.random() * 16 - 4;
        this.rocks.push({
          onLeft,
          edgeOffset,
          y: (i / 10) * (this.height + 160) - 80,
          radius,
          shade: Math.random() > 0.5 ? "#64748b" : "#475569",
          moss: Math.random() > 0.35,
        });
      }

      // Wooden footbridges spanning the river
      this.bridges = [
        { y: this.height * 0.22, plankCount: 6 },
        { y: this.height * 0.78 - this.height * 1.15, plankCount: 6 },
      ];

      // Colorful bank wildflowers
      this.bankFlowers = [];
      const flowerColors = ["#fb7185", "#facc15", "#f472b6", "#fef08a", "#c084fc"];
      for (let i = 0; i < 24; i += 1) {
        this.bankFlowers.push({
          onLeft: i % 2 === 0,
          ratio: 0.14 + Math.random() * 0.68,
          y: Math.random() * this.height,
          color: flowerColors[i % flowerColors.length],
          size: 3 + Math.random() * 2.5,
        });
      }

      // Drifting butterflies for lively nature ambience
      this.butterflies = [];
      const wingColors = ["#fde047", "#f472b6", "#38bdf8", "#fb923c"];
      for (let i = 0; i < 5; i += 1) {
        this.butterflies.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height,
          vx: (Math.random() > 0.5 ? 1 : -1) * (24 + Math.random() * 20),
          vy: (Math.random() - 0.5) * 18,
          phase: Math.random() * Math.PI * 2,
          color: wingColors[i % wingColors.length],
        });
      }

      // Natural aquatic wildlife: fish, turtles, and ducklings
      this.animals = [];
      const fishColors = ["#fb923c", "#fde047", "#38bdf8", "#f472b6"];
      for (let i = 0; i < 8; i += 1) {
        this.animals.push({
          kind: "fish",
          x: this.bankWidth + 30 + Math.random() * Math.max(40, riverSpan - 60),
          y: Math.random() * this.height,
          vx: (Math.random() > 0.5 ? 1 : -1) * (26 + Math.random() * 26),
          vy: (Math.random() - 0.5) * 18,
          baseSpeed: 28 + Math.random() * 24,
          size: 8 + Math.random() * 5,
          color: fishColors[i % fishColors.length],
          phase: Math.random() * Math.PI * 2,
          scaredTimer: 0,
        });
      }
      for (let i = 0; i < 3; i += 1) {
        this.animals.push({
          kind: "turtle",
          x: this.bankWidth + 40 + Math.random() * Math.max(40, riverSpan - 80),
          y: Math.random() * this.height,
          vx: (Math.random() > 0.5 ? 1 : -1) * (14 + Math.random() * 10),
          vy: 10 + Math.random() * 12,
          baseSpeed: 18,
          size: 13 + Math.random() * 4,
          color: "#15803d",
          phase: Math.random() * Math.PI * 2,
          scaredTimer: 0,
        });
      }
      for (let i = 0; i < 2; i += 1) {
        this.animals.push({
          kind: "duck",
          x: this.bankWidth + 36 + Math.random() * Math.max(40, riverSpan - 72),
          y: Math.random() * this.height,
          vx: (i % 2 === 0 ? 1 : -1) * 20,
          vy: 8,
          baseSpeed: 22,
          size: 11,
          color: "#facc15",
          phase: Math.random() * Math.PI * 2,
          scaredTimer: 0,
        });
      }
    }

    startGame(mode = "normal") {
      this.state = GameState.PLAYING;
      this.gameMode = typeof mode === "string" ? mode : mode ? "tutorial" : "normal";
      this.isTutorial = this.gameMode === "tutorial";
      this.activeMission = MISSIONS[this.missionIndex % MISSIONS.length];
      this.tutorialLane = 0;
      this.score = 0;
      this.health = 100;
      this.timeLeft = this.isTutorial
        ? 90
        : this.gameMode === "heavy"
          ? 40
          : this.gameMode === "polluted"
            ? 45
            : this.activeMission.time;
      this.missionGoal = this.isTutorial
        ? 8
        : this.gameMode === "heavy"
          ? 26
          : this.gameMode === "polluted"
            ? 22
            : this.activeMission.goal;
      this.collectedThisRun = 0;
      this.missedThisRun = 0;
      this.coinsThisRun = 0;
      this.disturbedThisRun = 0;
      this.penaltiesThisRun = 0;
      this.safeStreak = 0;
      this.wasteRun = { bottle: 0, can: 0, bag: 0 };
      this.elapsed = 0;
      this.spawnTimer = 0.6;
      this.trash = [];
      this.particles = [];
      this.popups = [];
      this.logs = [];
      this.pollutionZones = [];
      this.currentZones = [];
      this.powerups = [];
      this.powerupTimer = 7;
      this.boosts = { clean: 0, speed: 0, shield: 0 };
      this.hazardCooldown = 0;
      this.pulse.active = false;
      this.pulse.cooldown = 0;
      this.pulse.charges = this.isTutorial ? 99 : this.gameMode === "heavy" ? 3 : this.gameMode === "polluted" ? 4 : 5;
      this.pointerActive = false;

      if (!this.isTutorial) {
        this.seedRiverHazards();
      }
      this.player.x = this.width / 2;
      this.player.y = this.height - Math.max(92, this.height * 0.14);

      this.hideAllOverlays();
      this.ui.hud.classList.remove("hidden");
      this.startAmbientRiver();
      this.syncHud();
    }

    startAmbientRiver() {
      const ctx = this.ensureAudio();
      if (!ctx || this.riverNoiseStarted) return;
      this.riverNoiseStarted = true;

      // Gentle looping filtered noise to simulate flowing river ambience
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i += 1) {
        data[i] = (Math.random() * 2 - 1) * 0.25;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 340;

      const gain = ctx.createGain();
      gain.gain.value = 0.04;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start();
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

    getNextMode() {
      if (this.gameMode === "tutorial") return "normal";
      if (this.gameMode === "normal") return "polluted";
      if (this.gameMode === "polluted") return "heavy";
      return "normal";
    }

    startNextLevel() {
      this.startGame(this.getNextMode());
    }

    getModeMultiplier() {
      if (this.gameMode === "heavy") return 2;
      if (this.gameMode === "polluted") return 1.5;
      if (this.isTutorial) return 1;
      return 1.2;
    }

    completeLevel() {
      this.state = GameState.GAME_OVER;
      const mission = this.activeMission || MISSIONS[0];
      const mult = this.getModeMultiplier();
      const animalSafe = this.disturbedThisRun <= (this.isTutorial ? 0 : mission.maxDisturb);
      const healthGood = this.health >= 70;
      const stars = 1 + (animalSafe ? 1 : 0) + (healthGood ? 1 : 0);
      const timeBonus = Math.ceil(this.timeLeft) * 2;
      const bonusCoins = Math.round((10 + stars * 10 + (animalSafe ? mission.bonusCoins : 0)) * mult);
      const bonusScore = Math.round((50 + timeBonus + (animalSafe ? mission.bonusScore : 0)) * mult);

      if (!this.isTutorial && this.gameMode === "normal") {
        this.missionIndex = (this.missionIndex + 1) % MISSIONS.length;
      }

      this.score = Math.max(0, this.score + bonusScore - this.penaltiesThisRun);
      this.coinsThisRun += bonusCoins;

      this.stats.gamesPlayed += 1;
      this.stats.completedMissions = (this.stats.completedMissions || 0) + 1;
      if (!Array.isArray(this.stats.completedModes)) {
        this.stats.completedModes = [];
      }
      if (!this.stats.completedModes.includes(this.gameMode)) {
        this.stats.completedModes.push(this.gameMode);
      }
      this.stats.totalScore += this.score;
      this.stats.coins += this.coinsThisRun;
      this.stats.trashCollected += this.collectedThisRun;
      this.stats.totalMissed += this.missedThisRun;
      this.stats.totalDisturbed = (this.stats.totalDisturbed || 0) + this.disturbedThisRun;
      this.stats.waste.bottle += this.wasteRun.bottle;
      this.stats.waste.can += this.wasteRun.can;
      this.stats.waste.bag += this.wasteRun.bag;
      this.stats.lastScore = this.score;
      if (this.score > this.stats.bestScore) {
        this.stats.bestScore = this.score;
      }
      this.saveStats();

      const seen = this.collectedThisRun + this.missedThisRun;
      const baseSafety = seen > 0 ? Math.round((this.collectedThisRun / seen) * 100) : 100;
      const safetyPct = Math.max(0, Math.min(100, baseSafety - this.disturbedThisRun * 5));

      this.ui.completeStars.textContent = "⭐".repeat(stars) + "☆".repeat(3 - stars);
      this.ui.completeTitle.textContent = this.isTutorial
        ? "Tutorial Complete!"
        : this.gameMode === "heavy"
          ? "Heavily Polluted River Saved!"
          : this.gameMode === "polluted"
            ? "Polluted River Cleared!"
            : `${mission.title} Complete!`;
      this.ui.completeSubtitle.textContent = animalSafe
        ? `Animal protection passed! +${mission.bonusScore} bonus pts & +${mission.bonusCoins} bonus coins.`
        : `Target reached! Keep disturbances ≤${mission.maxDisturb} for the protection bonus.`;
      this.ui.completeScore.textContent = String(this.score);
      this.ui.completeCoins.textContent = `+${bonusCoins}`;
      this.ui.completeWaste.textContent = `${this.collectedThisRun}/${this.missionGoal}`;
      this.ui.completeSafety.textContent = `${safetyPct}%`;
      const nextModeLabels = {
        normal: "Next: Standard River",
        polluted: "Next: Polluted River",
        heavy: "Next: Heavily Polluted",
      };
      this.ui.nextLevelBtn.textContent = nextModeLabels[this.getNextMode()] || "Next Level";

      this.playSound("collect");
      this.hideAllOverlays();
      this.ui.completeOverlay.classList.remove("hidden");
      this.syncHud();
      this.syncDashboard();
    }

    endGame() {
      this.state = GameState.GAME_OVER;
      this.stats.gamesPlayed += 1;
      this.stats.completedMissions = (this.stats.completedMissions || 0) + 1;
      if (!Array.isArray(this.stats.completedModes)) {
        this.stats.completedModes = [];
      }
      if (!this.stats.completedModes.includes(this.gameMode)) {
        this.stats.completedModes.push(this.gameMode);
      }
      this.stats.totalScore += this.score;
      this.stats.coins += this.coinsThisRun;
      this.stats.trashCollected += this.collectedThisRun;
      this.stats.totalMissed += this.missedThisRun;
      this.stats.totalDisturbed = (this.stats.totalDisturbed || 0) + this.disturbedThisRun;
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
      const liveDisturbed = (this.stats.totalDisturbed || 0) + (this.state === GameState.PLAYING ? this.disturbedThisRun : 0);
      const totalSeen = liveTrash + liveMissed;
      const baseSafety = totalSeen > 0 ? Math.round((liveTrash / totalSeen) * 100) : 100;
      const safetyPct = Math.max(0, Math.min(100, baseSafety - liveDisturbed * 3));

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
      this.ui.dashGamesInline.textContent = `${this.stats.gamesPlayed} ${this.stats.gamesPlayed === 1 ? "run" : "runs"} • ${this.stats.completedMissions || 0} cleared`;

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
      const secs = Math.max(0, Math.ceil(this.timeLeft));
      this.ui.timerValue.textContent = `${secs}s`;
      this.ui.timerValue.classList.toggle("timer-low", secs <= 10);
      this.ui.wasteValue.textContent = `${this.collectedThisRun}/${this.missionGoal}`;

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

      const seen = this.collectedThisRun + this.missedThisRun;
      const baseSafety = seen > 0 ? Math.round((this.collectedThisRun / seen) * 100) : 100;
      const envSafety = Math.max(0, Math.min(100, baseSafety - this.disturbedThisRun * 5));
      this.ui.safetyValue.textContent = `${envSafety}%`;
      this.ui.safetyFill.style.width = `${envSafety}%`;

      const missionPct = Math.min(100, Math.round((this.collectedThisRun / this.missionGoal) * 100));
      this.ui.missionValue.textContent = `${missionPct}%`;
      this.ui.missionFill.style.width = `${missionPct}%`;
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
      const baseFlow = this.state === GameState.PLAYING
        ? this.isTutorial
          ? 78
          : this.gameMode === "heavy"
            ? 172 + Math.min(130, this.elapsed * 4.5)
            : this.gameMode === "polluted"
              ? 145 + Math.min(120, this.elapsed * 4)
              : diff.baseSpeed + Math.min(140, this.elapsed * 3.5)
        : 78;
      const currentSpeed = this.state === GameState.PAUSED ? 0 : baseFlow;

      this.scrollOffset = (this.scrollOffset + currentSpeed * dt) % 90;
      if (this.state !== GameState.PAUSED) {
        this.waveTime += dt;
        this.updateBackgroundProps(dt, currentSpeed);
      }

      if (this.state !== GameState.PLAYING) return;

      this.elapsed += dt;
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.syncHud();
        this.endGame();
        return;
      }
      this.syncHud();
      this.updatePlayer(dt);
      this.updateCleanPulse(dt);
      this.updateSpawner(dt, diff);
      this.updatePowerups(dt, currentSpeed);
      this.updateHazards(dt, currentSpeed);
      this.updateTrash(dt, currentSpeed, diff);
      this.updateParticles(dt);
      this.updatePopups(dt);
    }

    ensureAudio() {
      if (!this.settings.sound) return null;
      if (!this.audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    playSound(type) {
      const ctx = this.ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === "collect") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (type === "pulse") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.22);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.3);
      } else if (type === "miss") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.22);
      }
    }

    triggerCleanPulse() {
      if (this.pulse.cooldown > 0 || this.pulse.active) return;
      if (this.pulse.charges <= 0) {
        this.spawnPopup(this.player.x, this.player.y - 24, "No Pulse Charges!", "#fca5a5");
        this.playSound("miss");
        return;
      }
      if (!this.isTutorial) {
        this.pulse.charges -= 1;
      }
      const net = this.getScoopNetWorldPos();
      this.pulse.active = true;
      this.pulse.x = net.x;
      this.pulse.y = net.y;
      this.pulse.radius = 12;
      this.pulse.timer = 0;
      this.pulse.cooldown = this.pulse.maxCooldown;
      this.player.scoopTimer = 0.28;
      this.playSound("pulse");
      if (!this.isTutorial) {
        this.spawnPopup(this.player.x, this.player.y - 28, `Charges: ${this.pulse.charges}`, "#7dd3fc");
      }

      // Bonus reward when sweeping nearby trash with the cleaning tool
      let swept = 0;
      for (let i = this.trash.length - 1; i >= 0; i -= 1) {
        const item = this.trash[i];
        const dist = Math.hypot(item.x - net.x, item.y - net.y);
        if (dist <= this.pulse.maxRadius) {
          swept += 1;
          const bonusPts = item.points + (swept > 1 ? 5 : 0);
          this.score += bonusPts;
          this.coinsThisRun += item.coins;
          this.collectedThisRun += 1;
          if (this.wasteRun[item.kind] !== undefined) {
            this.wasteRun[item.kind] += 1;
          }
          if (this.settings.particles) {
            this.spawnCollectBurst(item.x, item.y, item.accent);
          }
          this.spawnPopup(item.x, item.y - 8, `+${bonusPts}${swept > 1 ? "!" : ""}`, "#fde047");
          this.trash.splice(i, 1);
        }
      }
      if (swept > 0) {
        this.playSound("collect");
        this.syncHud();
        if (this.collectedThisRun >= this.missionGoal) {
          this.completeLevel();
        }
      }
    }

    updateCleanPulse(dt) {
      if (this.pulse.cooldown > 0) {
        this.pulse.cooldown = Math.max(0, this.pulse.cooldown - dt);
      }
      if (this.pulse.active) {
        this.pulse.timer += dt;
        const progress = this.pulse.timer / this.pulse.duration;
        this.pulse.radius = 12 + (this.pulse.maxRadius - 12) * Math.min(1, progress);
        if (this.pulse.timer >= this.pulse.duration) {
          this.pulse.active = false;
        }
      }
    }

    spawnPopup(x, y, text, color = "#e0f2fe") {
      this.popups.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
    }

    updatePopups(dt) {
      for (let i = this.popups.length - 1; i >= 0; i -= 1) {
        const pop = this.popups[i];
        pop.y -= 42 * dt;
        pop.life -= dt;
        if (pop.life <= 0) {
          this.popups.splice(i, 1);
        }
      }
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

      for (const rock of this.rocks) {
        rock.y += baseSpeed * dt;
        if (rock.y - rock.radius > this.height + 40) {
          rock.y = -rock.radius - 40 - Math.random() * 80;
        }
      }

      for (const bridge of this.bridges) {
        bridge.y += baseSpeed * dt;
        if (bridge.y > this.height + 160) {
          bridge.y = -180 - Math.random() * 260;
        }
      }

      for (const flower of this.bankFlowers) {
        flower.y += baseSpeed * dt;
        if (flower.y > this.height + 20) {
          flower.y = -20;
        }
      }

      for (const b of this.butterflies) {
        b.phase += dt * 11;
        b.x += b.vx * dt;
        b.y += (b.vy + Math.sin(this.waveTime * 2 + b.phase * 0.1) * 14) * dt;
        if (b.x < -20) b.x = this.width + 20;
        if (b.x > this.width + 20) b.x = -20;
        if (b.y < -20) b.y = this.height + 20;
        if (b.y > this.height + 20) b.y = -20;
      }

      this.updateAnimals(dt, baseSpeed);
    }

    updateAnimals(dt, baseSpeed) {
      const minX = this.bankWidth + 24;
      const maxX = this.width - this.bankWidth - 24;

      for (const a of this.animals) {
        const tailRate = a.scaredTimer > 0 ? 15 : a.kind === "turtle" ? 4 : 8;
        a.phase += dt * tailRate;
        if (a.scaredTimer > 0) a.scaredTimer = Math.max(0, a.scaredTimer - dt);

        // Interactive avoidance & harmful disturbance detection
        if (this.state === GameState.PLAYING) {
          const dx = a.x - this.player.x;
          const dy = a.y - this.player.y;
          const dist = Math.hypot(dx, dy);
          const fleeRange = this.pulse.active ? 160 : 95;
          if (dist < fleeRange && dist > 1) {
            const push = (this.pulse.active ? 190 : 120) * (1 - dist / fleeRange);
            a.vx += (dx / dist) * push * dt * 4;
            a.vy += (dy / dist) * push * dt * 4;
            a.scaredTimer = Math.max(a.scaredTimer, 0.6);
          }

          // Detect close/harmful collision with wildlife
          const hitDist = this.player.width * 0.45 + a.size * 0.75;
          a.hitCooldown = Math.max(0, (a.hitCooldown || 0) - dt);
          if (hitDist > 0 && dist < hitDist && a.hitCooldown <= 0) {
            a.hitCooldown = 1.6;
            this.disturbedThisRun += 1;
            this.penaltiesThisRun += 10;
            this.safeStreak = 0;
            this.health = Math.max(0, this.health - 4);
            this.spawnPopup(a.x, a.y - 14, "-Safety!", "#f87171");
            this.playSound("miss");
            this.syncHud();
            if (this.health <= 0) {
              this.endGame();
              return;
            }
          }
        }

        // Gentle swimming sway + river flow
        a.x += a.vx * dt;
        a.y += (a.vy + baseSpeed * 0.25 + Math.sin(a.phase * 0.4) * 6) * dt;

        // Dampen back toward natural swim speed
        const speed = Math.hypot(a.vx, a.vy);
        const targetMax = a.scaredTimer > 0 ? a.baseSpeed * 3 : a.baseSpeed * 1.4;
        if (speed > targetMax) {
          const scale = targetMax / speed;
          a.vx *= scale;
          a.vy *= scale;
        }

        // Bounce cleanly off riverbanks
        if (a.x < minX) {
          a.x = minX;
          a.vx = Math.abs(a.vx) || a.baseSpeed * 0.8;
        } else if (a.x > maxX) {
          a.x = maxX;
          a.vx = -(Math.abs(a.vx) || a.baseSpeed * 0.8);
        }

        // Wrap vertically within the river
        if (a.y > this.height + 36) {
          a.y = -36;
          a.x = minX + Math.random() * Math.max(20, maxX - minX);
        } else if (a.y < -48) {
          a.y = this.height + 28;
        }
      }
    }

    updatePlayer(dt) {
      let ix = 0;
      let iy = 0;
      if (this.keys.has("arrowleft") || this.keys.has("a")) ix -= 1;
      if (this.keys.has("arrowright") || this.keys.has("d")) ix += 1;
      if (this.keys.has("arrowup") || this.keys.has("w")) iy -= 1;
      if (this.keys.has("arrowdown") || this.keys.has("s")) iy += 1;

      if (ix !== 0 || iy !== 0) {
        // Normalize diagonal input for consistent movement speed
        const mag = Math.hypot(ix, iy);
        ix /= mag;
        iy /= mag;
        this.player.vx += ix * this.player.accel * dt;
        this.player.vy += iy * this.player.accel * dt;
      } else if (this.pointerActive) {
        const dx = this.pointerX - this.player.x;
        const dy = this.pointerY - this.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 4) {
          const desiredSpeed = Math.min(this.player.maxSpeed * 1.25, dist * 8);
          this.player.vx += ((dx / dist) * desiredSpeed - this.player.vx) * Math.min(1, dt * 14);
          this.player.vy += ((dy / dist) * desiredSpeed - this.player.vy) * Math.min(1, dt * 14);
        } else {
          this.player.vx *= Math.max(0, 1 - this.player.friction * dt);
          this.player.vy *= Math.max(0, 1 - this.player.friction * dt);
        }
      } else {
        // Smooth damping when no key is held
        const damping = Math.exp(-this.player.friction * dt);
        this.player.vx *= damping;
        this.player.vy *= damping;
        if (Math.abs(this.player.vx) < 2) this.player.vx = 0;
        if (Math.abs(this.player.vy) < 2) this.player.vy = 0;
      }

      // Clamp total velocity to maxSpeed (boosted when speed power-up is active)
      const effectiveMaxSpeed = this.player.maxSpeed * (this.boosts.speed > 0 ? 1.45 : 1);
      const speed = Math.hypot(this.player.vx, this.player.vy);
      if (speed > effectiveMaxSpeed) {
        const scale = effectiveMaxSpeed / speed;
        this.player.vx *= scale;
        this.player.vy *= scale;
      }

      this.player.x = this.clampToRiver(this.player.x + this.player.vx * dt, this.player.width / 2);
      this.player.y = this.clampVertical(this.player.y + this.player.vy * dt, this.player.height / 2);

      // Motion lean & animation timers for the river-cleaner character
      const targetTilt = Math.max(-0.24, Math.min(0.24, this.player.vx / 1300));
      this.player.tilt += (targetTilt - this.player.tilt) * Math.min(1, dt * 11);
      const speedFactor = 1 + Math.min(2, speed / 210);
      this.player.animPhase += dt * 4.5 * speedFactor;

      if (this.player.scoopTimer > 0) {
        this.player.scoopTimer = Math.max(0, this.player.scoopTimer - dt);
      }
    }

    seedRiverHazards() {
      const riverSpan = Math.max(80, this.width - this.bankWidth * 2);
      const isHeavy = this.gameMode === "heavy";
      const isPolluted = this.gameMode === "polluted" || isHeavy;

      this.logs = [];
      const logCount = isHeavy ? 5 : isPolluted ? 4 : 2;
      for (let i = 0; i < logCount; i += 1) {
        this.logs.push({
          x: this.bankWidth + 55 + Math.random() * Math.max(40, riverSpan - 110),
          y: -120 - i * 220,
          width: 68 + Math.random() * 28,
          height: 18,
          vx: (Math.random() > 0.5 ? 1 : -1) * (isHeavy ? 52 : isPolluted ? 38 : 22),
          angle: (Math.random() - 0.5) * 0.25,
        });
      }

      this.pollutionZones = [];
      const zoneCount = isHeavy ? 4 : isPolluted ? 3 : 1;
      for (let i = 0; i < zoneCount; i += 1) {
        this.pollutionZones.push({
          x: this.bankWidth + 70 + Math.random() * Math.max(40, riverSpan - 140),
          y: -220 - i * 320,
          rx: 42 + Math.random() * 18,
          ry: 26 + Math.random() * 12,
          phase: Math.random() * Math.PI * 2,
        });
      }

      this.currentZones = [];
      const currentPower = isHeavy ? 185 : isPolluted ? 140 : 115;
      for (let i = 0; i < 2; i += 1) {
        this.currentZones.push({
          x: this.bankWidth + riverSpan * (i === 0 ? 0.3 : 0.7),
          y: i * (this.height * 0.55) - 100,
          width: isHeavy ? 72 : 58,
          height: isHeavy ? 180 : 160,
          pushX: i === 0 ? currentPower : -currentPower,
        });
      }
    }

    updateHazards(dt, currentSpeed) {
      if (this.isTutorial) return;
      const riverSpan = Math.max(80, this.width - this.bankWidth * 2);
      const minX = this.bankWidth + 46;
      const maxX = this.width - this.bankWidth - 46;
      this.hazardCooldown = Math.max(0, (this.hazardCooldown || 0) - dt);

      // Directional water currents push the boat smoothly sideways
      for (const cz of this.currentZones) {
        cz.y += currentSpeed * 0.45 * dt;
        if (cz.y - cz.height / 2 > this.height + 60) {
          cz.y = -cz.height;
          cz.x = this.bankWidth + 50 + Math.random() * Math.max(40, riverSpan - 100);
        }
        if (
          Math.abs(this.player.x - cz.x) < cz.width / 2 + this.player.width * 0.35 &&
          Math.abs(this.player.y - cz.y) < cz.height / 2 + this.player.height * 0.3
        ) {
          this.player.vx += cz.pushX * dt * 2.8;
        }
      }

      // Floating logs (moving obstacles)
      for (const log of this.logs) {
        log.y += currentSpeed * 0.78 * dt;
        log.x += log.vx * dt;
        if (log.x < minX) {
          log.x = minX;
          log.vx = Math.abs(log.vx);
        } else if (log.x > maxX) {
          log.x = maxX;
          log.vx = -Math.abs(log.vx);
        }
        if (log.y > this.height + 70) {
          log.y = -110 - Math.random() * 140;
          log.x = minX + Math.random() * Math.max(20, maxX - minX);
        }
        const hitX = Math.abs(this.player.x - log.x) < log.width * 0.46 + this.player.width * 0.32;
        const hitY = Math.abs(this.player.y - log.y) < log.height * 0.65 + this.player.height * 0.32;
        if (hitX && hitY && this.hazardCooldown <= 0) {
          this.hazardCooldown = 1.1;
          if (this.boosts.shield > 0) {
            this.spawnPopup(this.player.x, this.player.y - 26, "Blocked!", "#6ee7b7");
            continue;
          }
          this.health = Math.max(0, this.health - 8);
          this.safeStreak = 0;
          this.spawnPopup(this.player.x, this.player.y - 26, "Log Hit! -8", "#fca5a5");
          this.playSound("miss");
          this.syncHud();
          if (this.health <= 0) {
            this.endGame();
            return;
          }
        }
      }

      // Dangerous pollution zones (oil/toxic slicks)
      for (const z of this.pollutionZones) {
        z.phase += dt * 3;
        z.y += currentSpeed * 0.62 * dt;
        if (z.y - z.ry > this.height + 60) {
          z.y = -z.ry - 140 - Math.random() * 180;
          z.x = minX + Math.random() * Math.max(20, maxX - minX);
        }
        const nx = (this.player.x - z.x) / (z.rx + 8);
        const ny = (this.player.y - z.y) / (z.ry + 8);
        if (nx * nx + ny * ny <= 1 && this.hazardCooldown <= 0) {
          this.hazardCooldown = 0.9;
          this.health = Math.max(0, this.health - 5);
          this.spawnPopup(this.player.x, this.player.y - 22, "Toxic Zone! -5", "#c084fc");
          this.playSound("miss");
          this.syncHud();
          if (this.health <= 0) {
            this.endGame();
            return;
          }
        }
      }
    }

    drawHazards(ctx) {
      if (this.isTutorial) return;

      // Water current lanes
      for (const cz of this.currentZones) {
        ctx.save();
        ctx.translate(cz.x, cz.y);
        ctx.fillStyle = "rgba(186, 242, 255, 0.14)";
        ctx.strokeStyle = "rgba(186, 242, 255, 0.36)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-cz.width / 2, -cz.height / 2, cz.width, cz.height, 18);
        ctx.fill();
        ctx.stroke();

        // Directional chevron arrows
        const dir = cz.pushX > 0 ? 1 : -1;
        ctx.strokeStyle = "rgba(224, 248, 255, 0.65)";
        ctx.lineWidth = 2.5;
        for (let y = -cz.height / 2 + 30; y < cz.height / 2 - 15; y += 36) {
          const shift = Math.sin(this.waveTime * 4 + y * 0.05) * 4 * dir;
          ctx.beginPath();
          ctx.moveTo(-7 * dir + shift, y - 6);
          ctx.lineTo(5 * dir + shift, y);
          ctx.lineTo(-7 * dir + shift, y + 6);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Dangerous pollution zones (toxic oil slicks)
      for (const z of this.pollutionZones) {
        const pulse = 1 + Math.sin(z.phase) * 0.07;
        ctx.save();
        ctx.translate(z.x, z.y);
        ctx.fillStyle = "rgba(88, 28, 135, 0.42)";
        ctx.strokeStyle = "rgba(192, 132, 252, 0.7)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, z.rx * pulse, z.ry * pulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(233, 213, 255, 0.25)";
        ctx.beginPath();
        ctx.ellipse(-z.rx * 0.2, -z.ry * 0.15, z.rx * 0.45, z.ry * 0.3, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating logs
      for (const log of this.logs) {
        ctx.save();
        ctx.translate(log.x, log.y);
        ctx.rotate(log.angle);
        ctx.fillStyle = "rgba(3, 24, 36, 0.32)";
        ctx.beginPath();
        ctx.roundRect(-log.width / 2, -log.height / 2 + 5, log.width, log.height, 8);
        ctx.fill();
        ctx.fillStyle = "#78350f";
        ctx.beginPath();
        ctx.roundRect(-log.width / 2, -log.height / 2, log.width, log.height, 8);
        ctx.fill();
        ctx.fillStyle = "#a16207";
        ctx.fillRect(-log.width / 2 + 10, -4, log.width - 20, 4);
        ctx.fillStyle = "#d6b084";
        ctx.beginPath();
        ctx.ellipse(-log.width / 2 + 4, 0, 5, log.height * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    updatePowerups(dt, currentSpeed) {
      this.boosts.clean = Math.max(0, this.boosts.clean - dt);
      this.boosts.speed = Math.max(0, this.boosts.speed - dt);
      this.boosts.shield = Math.max(0, this.boosts.shield - dt);

      this.powerupTimer -= dt;
      if (this.powerupTimer <= 0) {
        const template = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
        const riverSpan = Math.max(60, this.width - this.bankWidth * 2);
        this.powerups.push({
          ...template,
          x: this.bankWidth + 32 + Math.random() * Math.max(20, riverSpan - 64),
          y: -24,
          radius: 17,
          phase: 0,
        });
        this.powerupTimer = 8 + Math.random() * 5;
      }

      for (let i = this.powerups.length - 1; i >= 0; i -= 1) {
        const p = this.powerups[i];
        p.phase += dt * 4;
        p.y += currentSpeed * 0.72 * dt;
        const dist = Math.hypot(p.x - this.player.x, p.y - this.player.y);
        if (dist <= this.player.width * 0.6 + p.radius) {
          if (p.kind === "clean") {
            this.boosts.clean = p.duration;
            this.pulse.charges += 2;
          } else if (p.kind === "speed") {
            this.boosts.speed = p.duration;
          } else if (p.kind === "shield") {
            this.boosts.shield = p.duration;
          } else if (p.kind === "coins") {
            this.coinsThisRun += 15;
            this.score += 30;
          }
          if (this.settings.particles) {
            this.spawnCollectBurst(p.x, p.y, p.color);
          }
          this.spawnPopup(p.x, p.y - 12, p.label, p.color);
          this.playSound("pulse");
          this.powerups.splice(i, 1);
          this.syncHud();
          continue;
        }
        if (p.y > this.height + 30) {
          this.powerups.splice(i, 1);
        }
      }
    }

    drawPowerups(ctx) {
      for (const p of this.powerups) {
        const pulse = 1 + Math.sin(p.phase) * 0.1;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#04212e";
        ctx.font = "bold 16px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.symbol, 0, 1);
        ctx.restore();
      }
    }

    updateSpawner(dt, diff) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        if (this.isTutorial) {
          this.spawnTutorialTrash();
          this.spawnTimer = 1.9;
        } else if (this.gameMode === "heavy") {
          this.spawnTrash();
          this.spawnTrash();
          if (Math.random() < 0.45) this.spawnTrash();
          const interval = Math.max(0.38, 0.78 - this.elapsed * 0.012);
          this.spawnTimer = interval + Math.random() * 0.16;
        } else if (this.gameMode === "polluted") {
          this.spawnTrash();
          if (Math.random() < 0.35) this.spawnTrash();
          const interval = Math.max(0.42, 0.92 - this.elapsed * 0.012);
          this.spawnTimer = interval + Math.random() * 0.2;
        } else {
          this.spawnTrash();
          const interval = Math.max(diff.spawnMin, diff.spawnBase - this.elapsed * 0.015);
          this.spawnTimer = interval + Math.random() * 0.35;
        }
      }
    }

    spawnTutorialTrash() {
      const lanes = [0.3, 0.5, 0.7];
      const laneRatio = lanes[this.tutorialLane % lanes.length];
      this.tutorialLane += 1;
      const template = TRASH_TYPES[this.tutorialLane % 3]; // bottle, can, bag
      const x = this.bankWidth + (this.width - this.bankWidth * 2) * laneRatio;
      this.trash.push({
        ...template,
        scale: 1.05,
        radius: template.radius * 1.05,
        x,
        y: -26,
        rotation: 0,
        spin: 0.6,
        driftPhase: 0,
        driftSpeed: 4,
        bobPhase: 0,
        speedMult: 0.9,
      });
    }

    spawnTrash() {
      const template = TRASH_TYPES[Math.floor(Math.random() * TRASH_TYPES.length)];
      const scale = 0.8 + Math.random() * 0.55;
      const radius = template.radius * scale;
      const margin = radius + 12;
      const x = this.bankWidth + margin + Math.random() * Math.max(20, this.width - (this.bankWidth + margin) * 2);

      this.trash.push({
        ...template,
        scale,
        radius,
        x,
        y: -radius - 14 - Math.random() * 30,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 2.4,
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: 12 + Math.random() * 22,
        bobPhase: Math.random() * Math.PI * 2,
        speedMult: 0.86 + Math.random() * 0.3,
      });
    }

    getScoopNetWorldPos() {
      const isScooping = this.player.scoopTimer > 0;
      const scoopProgress = isScooping ? Math.sin((this.player.scoopTimer / 0.28) * Math.PI) : 0;
      const localAngle = isScooping
        ? this.player.scoopAngle - this.player.tilt
        : -Math.PI / 2 + Math.sin(this.player.animPhase * 0.9) * 0.22;
      const handleLen = 30 + scoopProgress * 18;
      const handX = 8;
      const handY = -4;
      const lx = handX + Math.cos(localAngle) * handleLen;
      const ly = handY + Math.sin(localAngle) * handleLen;
      const cos = Math.cos(this.player.tilt);
      const sin = Math.sin(this.player.tilt);
      return {
        x: this.player.x + lx * cos - ly * sin,
        y: this.player.y + lx * sin + ly * cos,
        radius: 13,
      };
    }

    updateTrash(dt, currentSpeed, diff) {
      const hullRadius = this.player.width * 0.56;
      const net = this.getScoopNetWorldPos();

      for (let i = this.trash.length - 1; i >= 0; i -= 1) {
        const item = this.trash[i];
        item.y += currentSpeed * (item.speedMult || 1) * dt;
        item.rotation += item.spin * dt;
        item.driftPhase += dt * 2.1;
        item.bobPhase = (item.bobPhase || 0) + dt * 3.4;
        item.x = this.clampToRiver(
          item.x + Math.sin(item.driftPhase) * item.driftSpeed * dt,
          item.radius + 4
        );

        // Accurate collision against both the boat hull and the scoop net hoop
        const hullDx = item.x - this.player.x;
        const hullDy = item.y - this.player.y;
        const hitHull = Math.hypot(hullDx, hullDy) <= hullRadius + item.radius * 0.78;
        const hitNet = Math.hypot(item.x - net.x, item.y - net.y) <= net.radius + item.radius * 0.85;

        if (hitHull || hitNet) {
          this.safeStreak += 1;
          const safeBonus = this.safeStreak > 0 && this.safeStreak % 3 === 0 ? 5 : 0;
          this.score += item.points + safeBonus;
          this.coinsThisRun += item.coins + (safeBonus > 0 ? 1 : 0);
          this.collectedThisRun += 1;
          this.player.scoopTimer = 0.28;
          this.player.scoopAngle = Math.atan2(hullDy, hullDx);
          if (this.wasteRun[item.kind] !== undefined) {
            this.wasteRun[item.kind] += 1;
          }
          if (this.settings.particles) {
            this.spawnCollectBurst(item.x, item.y, item.accent);
          }
          if (safeBonus > 0) {
            this.spawnPopup(item.x, item.y - 12, `Safe Clean +${item.points + safeBonus}!`, "#6ee7b7");
          } else {
            this.spawnPopup(item.x, item.y - 8, `+${item.points}`, "#ffffff");
          }
          this.playSound("collect");
          this.trash.splice(i, 1);
          this.syncHud();
          if (this.collectedThisRun >= this.missionGoal) {
            this.completeLevel();
            return;
          }
          continue;
        }

        if (item.y - item.radius > this.height) {
          this.missedThisRun += 1;
          this.playSound("miss");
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
      this.drawAnimals(ctx);
      this.drawLilyPads(ctx);
      this.drawRocks(ctx);
      this.drawBanks(ctx);

      if (this.state === GameState.PLAYING || this.state === GameState.PAUSED || this.state === GameState.GAME_OVER) {
        this.drawHazards(ctx);
        this.drawPowerups(ctx);
        this.drawCleanPulse(ctx);
        this.drawTrash(ctx);
        this.drawPlayer(ctx);
        if (this.boosts.shield > 0 && this.state === GameState.PLAYING) {
          ctx.save();
          ctx.strokeStyle = "rgba(52, 211, 153, 0.85)";
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(this.player.x, this.player.y, this.player.width * 0.85, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        this.drawParticles(ctx);
        this.drawPopups(ctx);
        if (this.isTutorial && this.state === GameState.PLAYING) {
          this.drawTutorialBanner(ctx);
        }
      } else {
        // Gentle drifting boat silhouette on the menu screen
        this.drawMenuBoat(ctx);
      }

      this.drawBridges(ctx);
      this.drawButterflies(ctx);
    }

    drawTutorialBanner(ctx) {
      const msg =
        this.collectedThisRun < 2
          ? "Tutorial: Move with Arrow keys / WASD or drag to scoop the bottle!"
          : this.collectedThisRun < 5
            ? "Great job! Press E or F to sweep nearby waste with your net pulse!"
            : "Almost done! Collect 8 items to finish the clean river tutorial.";
      ctx.save();
      ctx.font = "600 15px 'Segoe UI', system-ui, sans-serif";
      const tw = ctx.measureText(msg).width;
      const bw = Math.min(this.width - 32, tw + 34);
      const bx = (this.width - bw) / 2;
      const by = this.height - 52;
      ctx.fillStyle = "rgba(6, 36, 50, 0.82)";
      ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 36, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e0f2fe";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(msg, this.width / 2, by + 18);
      ctx.restore();
    }

    drawRiver(ctx) {
      const grad = ctx.createLinearGradient(this.bankWidth, 0, this.width - this.bankWidth, 0);
      if (this.isTutorial) {
        grad.addColorStop(0, "#0891b2");
        grad.addColorStop(0.5, "#22d3ee");
        grad.addColorStop(1, "#0891b2");
      } else if (this.gameMode === "heavy") {
        grad.addColorStop(0, "#292524");
        grad.addColorStop(0.5, "#3f4634");
        grad.addColorStop(1, "#292524");
      } else if (this.gameMode === "polluted") {
        grad.addColorStop(0, "#2f4f3e");
        grad.addColorStop(0.5, "#4d6b53");
        grad.addColorStop(1, "#2f4f3e");
      } else {
        grad.addColorStop(0, "#0b4f6c");
        grad.addColorStop(0.28, "#0e7fa3");
        grad.addColorStop(0.5, "#159ec2");
        grad.addColorStop(0.72, "#0e7fa3");
        grad.addColorStop(1, "#0b4f6c");
      }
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
          ctx.fillStyle = pad.flowerColor || "#fbcfe8";
          ctx.beginPath();
          ctx.arc(0, 0, pad.radius * 0.34, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(0, 0, pad.radius * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawRocks(ctx) {
      for (const rock of this.rocks) {
        const x = rock.onLeft
          ? this.bankWidth + rock.edgeOffset
          : this.width - this.bankWidth - rock.edgeOffset;
        const y = rock.y;
        const r = rock.radius;
        const foamPulse = 1 + Math.sin(this.waveTime * 3.2 + y * 0.05) * 0.12;

        // Animated water foam ring around rock
        ctx.save();
        ctx.strokeStyle = "rgba(224, 250, 255, 0.55)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(x, y + 3, r * 1.18 * foamPulse, r * 0.9 * foamPulse, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Shadow
        ctx.fillStyle = "rgba(3, 30, 44, 0.32)";
        ctx.beginPath();
        ctx.ellipse(x + 2, y + 5, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        // Boulder body
        ctx.fillStyle = rock.shade;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();

        // Highlight
        ctx.fillStyle = "rgba(226, 232, 240, 0.28)";
        ctx.beginPath();
        ctx.ellipse(x - r * 0.26, y - r * 0.22, r * 0.42, r * 0.25, -0.3, 0, Math.PI * 2);
        ctx.fill();

        // Moss patch
        if (rock.moss) {
          ctx.fillStyle = "rgba(74, 222, 128, 0.55)";
          ctx.beginPath();
          ctx.ellipse(x + r * 0.18, y - r * 0.12, r * 0.35, r * 0.2, 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawBridges(ctx) {
      const bridgeHeight = 46;
      const startX = Math.max(0, this.bankWidth - 18);
      const endX = Math.min(this.width, this.width - this.bankWidth + 18);
      const span = endX - startX;

      for (const bridge of this.bridges) {
        const y = bridge.y;
        if (y + bridgeHeight + 30 < 0 || y - 30 > this.height) continue;

        ctx.save();
        // Water shadow beneath bridge
        ctx.fillStyle = "rgba(3, 28, 42, 0.28)";
        ctx.fillRect(startX, y + 14, span, bridgeHeight);

        // Wooden deck planks
        ctx.fillStyle = "#92400e";
        ctx.fillRect(startX, y, span, bridgeHeight);

        ctx.fillStyle = "#b45309";
        const plankW = 24;
        for (let x = startX + 2; x < endX - 6; x += plankW) {
          ctx.fillRect(x, y + 2, plankW - 4, bridgeHeight - 4);
        }

        // Top & bottom wooden railings
        ctx.fillStyle = "#78350f";
        ctx.fillRect(startX - 4, y - 5, span + 8, 7);
        ctx.fillRect(startX - 4, y + bridgeHeight - 2, span + 8, 7);

        // Railing posts
        ctx.fillStyle = "#d97706";
        for (let x = startX + 6; x <= endX - 6; x += 56) {
          ctx.fillRect(x, y - 7, 6, 11);
          ctx.fillRect(x, y + bridgeHeight - 4, 6, 11);
        }
        ctx.restore();
      }
    }

    drawAnimals(ctx) {
      for (const a of this.animals) {
        const angle = Math.atan2(a.vy, a.vx);
        const wag = Math.sin(a.phase);

        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(angle);

        if (a.kind === "fish") {
          ctx.globalAlpha = 0.82;
          // Tail fin
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.moveTo(-a.size * 0.7, 0);
          ctx.lineTo(-a.size * 1.65, -a.size * 0.55 + wag * 3.5);
          ctx.lineTo(-a.size * 1.65, a.size * 0.55 + wag * 3.5);
          ctx.closePath();
          ctx.fill();
          // Body
          ctx.beginPath();
          ctx.ellipse(0, 0, a.size, a.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
          // Eye
          ctx.fillStyle = "#0f172a";
          ctx.beginPath();
          ctx.arc(a.size * 0.45, -a.size * 0.14, 1.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (a.kind === "turtle") {
          // Animated flippers
          const paddle = wag * 0.35;
          ctx.fillStyle = "#4ade80";
          ctx.save();
          ctx.rotate(paddle);
          ctx.beginPath();
          ctx.ellipse(a.size * 0.35, -a.size * 0.78, 5, 3, -0.4, 0, Math.PI * 2);
          ctx.ellipse(a.size * 0.35, a.size * 0.78, 5, 3, 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.beginPath();
          ctx.ellipse(-a.size * 0.55, -a.size * 0.62, 4, 2.5, 0.3, 0, Math.PI * 2);
          ctx.ellipse(-a.size * 0.55, a.size * 0.62, 4, 2.5, -0.3, 0, Math.PI * 2);
          ctx.fill();
          // Head
          ctx.beginPath();
          ctx.arc(a.size * 0.95, 0, 4.5, 0, Math.PI * 2);
          ctx.fill();
          // Shell
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, a.size * 0.85, a.size * 0.68, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#86efac";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(0, 0, a.size * 0.5, a.size * 0.36, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          // Swimming duckling
          ctx.strokeStyle = "rgba(224, 248, 255, 0.45)";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(-4, 0, a.size * 1.15, Math.PI * 0.65, Math.PI * 1.35);
          ctx.stroke();
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, a.size, a.size * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(a.size * 0.55, 0, a.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.moveTo(a.size * 0.95, -2.5);
          ctx.lineTo(a.size * 1.4, 0);
          ctx.lineTo(a.size * 0.95, 2.5);
          ctx.closePath();
          ctx.fill();
        }

        ctx.restore();
      }
    }

    drawButterflies(ctx) {
      for (const b of this.butterflies) {
        const flap = Math.abs(Math.sin(b.phase)) * 6 + 2;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.ellipse(-flap * 0.5, 0, flap, 3.2, -0.3, 0, Math.PI * 2);
        ctx.ellipse(flap * 0.5, 0, flap, 3.2, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(-1, -3, 2, 6);
        ctx.restore();
      }
    }

    drawBanks(ctx) {
      // Rich layered grass banks
      const leftGrad = ctx.createLinearGradient(0, 0, this.bankWidth, 0);
      leftGrad.addColorStop(0, "#14532d");
      leftGrad.addColorStop(0.7, "#1f6f3b");
      leftGrad.addColorStop(1, "#34a853");
      ctx.fillStyle = leftGrad;
      ctx.fillRect(0, 0, this.bankWidth, this.height);

      const rightGrad = ctx.createLinearGradient(this.width - this.bankWidth, 0, this.width, 0);
      rightGrad.addColorStop(0, "#34a853");
      rightGrad.addColorStop(0.3, "#1f6f3b");
      rightGrad.addColorStop(1, "#14532d");
      ctx.fillStyle = rightGrad;
      ctx.fillRect(this.width - this.bankWidth, 0, this.bankWidth, this.height);

      // Shoreline foam edge
      ctx.fillStyle = "rgba(186, 242, 255, 0.6)";
      ctx.fillRect(this.bankWidth - 5, 0, 5, this.height);
      ctx.fillRect(this.width - this.bankWidth, 0, 5, this.height);

      // Grass blades & reeds along shoreline
      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 2;
      for (let y = -45 + this.scrollOffset; y < this.height + 45; y += 30) {
        const sway = Math.sin(this.waveTime * 2.4 + y * 0.04) * 4;
        ctx.beginPath();
        ctx.moveTo(this.bankWidth - 4, y);
        ctx.lineTo(this.bankWidth - 11 + sway, y - 8);
        ctx.moveTo(this.width - this.bankWidth + 4, y + 12);
        ctx.lineTo(this.width - this.bankWidth + 11 - sway, y + 4);
        ctx.stroke();
      }

      // Wildflowers
      for (const f of this.bankFlowers) {
        const fx = f.onLeft
          ? f.ratio * this.bankWidth
          : this.width - f.ratio * this.bankWidth;
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(fx, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(fx, f.y, f.size * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }

      // Scrolling colorful trees & shrubs along banks
      const step = 90;
      for (let y = -step + this.scrollOffset; y < this.height + step; y += step) {
        const sway = Math.sin(this.waveTime * 1.6 + y * 0.02) * 2.5;
        const treeR = Math.min(24, this.bankWidth * 0.34);

        // Left tree shadow + layered canopy
        ctx.fillStyle = "rgba(10, 42, 24, 0.32)";
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.48 + 4, y + 5, treeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#2e8b57";
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.44 + sway, y, treeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#4ade80";
        ctx.beginPath();
        ctx.arc(this.bankWidth * 0.36 + sway, y - 5, treeR * 0.58, 0, Math.PI * 2);
        ctx.fill();

        // Right tree shadow + layered canopy
        ctx.fillStyle = "rgba(10, 42, 24, 0.32)";
        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.48 + 4, y + 45, treeR * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#2e8b57";
        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.44 - sway, y + 40, treeR * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#4ade80";
        ctx.beginPath();
        ctx.arc(this.width - this.bankWidth * 0.36 - sway, y + 35, treeR * 0.54, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawPlayer(ctx) {
      this.drawBoatSprite(
        ctx,
        this.player.x,
        this.player.y,
        this.player.width,
        this.player.height,
        this.player.tilt,
        this.player.animPhase,
        this.player.scoopTimer,
        this.player.scoopAngle
      );
    }

    drawMenuBoat(ctx) {
      const bobX = this.width * 0.5 + Math.sin(this.waveTime * 0.9) * Math.min(90, this.width * 0.12);
      const bobY = this.height * 0.86 + Math.cos(this.waveTime * 1.6) * 5;
      const tilt = Math.cos(this.waveTime * 0.9) * 0.08;
      this.drawBoatSprite(ctx, bobX, bobY, 50, 72, tilt, this.waveTime * 3.5, 0, -Math.PI / 2);
    }

    drawTrash(ctx) {
      for (const item of this.trash) {
        const bob = 1 + Math.sin(item.bobPhase || 0) * 0.06;
        const scale = (item.scale || 1) * bob;

        ctx.save();
        ctx.translate(item.x, item.y);

        // Soft animated water ripple ring around floating garbage
        ctx.strokeStyle = "rgba(224, 248, 255, 0.35)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 3, item.radius * (1.12 + (bob - 1) * 1.4), item.radius * 0.78, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(item.rotation);
        ctx.scale(scale, scale);

        if (item.kind === "bottle") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.roundRect(-7, -14, 14, 24, 5);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.45)";
          ctx.fillRect(-4, -7, 3, 12);
          ctx.fillStyle = item.accent;
          ctx.fillRect(-4, -18, 8, 5);
          ctx.fillStyle = "#0284c7";
          ctx.fillRect(-4.5, -20, 9, 3);
        } else if (item.kind === "can") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.roundRect(-8, -11, 16, 22, 4);
          ctx.fill();
          ctx.fillStyle = item.accent;
          ctx.fillRect(-8, -3, 16, 5);
          ctx.fillStyle = "#cbd5e1";
          ctx.fillRect(-7, -11, 14, 3);
        } else if (item.kind === "bag") {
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
        } else if (item.kind === "wrapper") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.moveTo(-13, -6);
          ctx.lineTo(-7, -8);
          ctx.lineTo(7, -8);
          ctx.lineTo(13, -6);
          ctx.lineTo(10, 0);
          ctx.lineTo(13, 6);
          ctx.lineTo(7, 8);
          ctx.lineTo(-7, 8);
          ctx.lineTo(-13, 6);
          ctx.lineTo(-10, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = item.accent;
          ctx.fillRect(-5, -4, 10, 8);
        } else if (item.kind === "cup") {
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.moveTo(-9, -11);
          ctx.lineTo(9, -11);
          ctx.lineTo(6, 12);
          ctx.lineTo(-6, 12);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = item.accent;
          ctx.fillRect(-10, -13, 20, 4);
          ctx.strokeStyle = "#f97316";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(2, -13);
          ctx.lineTo(5, -20);
          ctx.stroke();
        } else {
          // Floating rubber tire
          ctx.fillStyle = item.color;
          ctx.beginPath();
          ctx.arc(0, 0, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#0e7fa3";
          ctx.beginPath();
          ctx.arc(0, 0, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = item.accent;
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, 13, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        ctx.restore();
      }
    }

    drawBoatSprite(ctx, x, y, width, height, tilt = 0, animPhase = 0, scoopTimer = 0, scoopAngle = -Math.PI / 2) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);

      // Animated boat wake
      const wakeSwing = Math.sin(animPhase * 1.4) * 3;
      ctx.strokeStyle = "rgba(224, 248, 255, 0.45)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-width * 0.35, height * 0.42);
      ctx.lineTo(-width * 0.68 - wakeSwing, height * 0.82);
      ctx.moveTo(width * 0.35, height * 0.42);
      ctx.lineTo(width * 0.68 + wakeSwing, height * 0.82);
      ctx.stroke();

      // Boat hull
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.moveTo(0, -height / 2);
      ctx.quadraticCurveTo(width / 2, -height * 0.08, width * 0.42, height / 2);
      ctx.lineTo(-width * 0.42, height / 2);
      ctx.quadraticCurveTo(-width / 2, -height * 0.08, 0, -height / 2);
      ctx.closePath();
      ctx.fill();

      // Inner wooden deck
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.roundRect(-width * 0.3, -height * 0.18, width * 0.6, height * 0.54, 10);
      ctx.fill();

      // Animated waste collection scoop net
      const isScooping = scoopTimer > 0;
      const scoopProgress = isScooping ? Math.sin((scoopTimer / 0.28) * Math.PI) : 0;
      const netAngle = isScooping
        ? scoopAngle - tilt
        : -Math.PI / 2 + Math.sin(animPhase * 0.9) * 0.22;
      const handleLen = 30 + scoopProgress * 18;
      const handX = 8;
      const handY = -4;
      const netX = handX + Math.cos(netAngle) * handleLen;
      const netY = handY + Math.sin(netAngle) * handleLen;

      // Pole
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(netX, netY);
      ctx.stroke();

      // Scoop net hoop & mesh
      ctx.save();
      ctx.translate(netX, netY);
      ctx.rotate(netAngle + Math.PI / 2);
      ctx.fillStyle = isScooping ? "rgba(56, 189, 248, 0.55)" : "rgba(224, 242, 254, 0.42)";
      ctx.strokeStyle = "#0ea5e9";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // River-cleaner character (shoulders, safety vest, bobbing head, eco cap)
      const bodyBob = Math.sin(animPhase) * 1.6;
      ctx.save();
      ctx.translate(0, 4 + bodyBob);

      // Shoulders / bright eco safety vest
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.ellipse(0, 6, 13, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(-10, 3, 20, 4);

      // Arms (animated reaching toward the scoop pole)
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(handX - 4, handY);
      ctx.moveTo(10, 4);
      ctx.lineTo(handX, handY);
      ctx.stroke();

      // Head
      ctx.fillStyle = "#fed7aa";
      ctx.beginPath();
      ctx.arc(0, -4, 9, 0, Math.PI * 2);
      ctx.fill();

      // Eco cap & visor
      ctx.fillStyle = "#0284c7";
      ctx.beginPath();
      ctx.arc(0, -6, 9, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#0369a1";
      ctx.beginPath();
      ctx.roundRect(-8, -9, 16, 4, 2);
      ctx.fill();

      ctx.restore();
      ctx.restore();
    }

    drawCleanPulse(ctx) {
      if (!this.pulse.active) return;
      const alpha = Math.max(0, 1 - this.pulse.timer / this.pulse.duration);
      ctx.save();
      ctx.strokeStyle = `rgba(125, 211, 252, ${alpha * 0.9})`;
      ctx.fillStyle = `rgba(34, 211, 238, ${alpha * 0.14})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(this.pulse.x, this.pulse.y, this.pulse.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    drawPopups(ctx) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "bold 16px 'Segoe UI', system-ui, sans-serif";
      for (const pop of this.popups) {
        const alpha = Math.max(0, pop.life / pop.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "#04212e";
        ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;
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
    timerValue: document.getElementById("timer-value"),
    wasteValue: document.getElementById("waste-value"),
    healthFill: document.getElementById("health-fill"),
    safetyValue: document.getElementById("safety-value"),
    safetyFill: document.getElementById("safety-fill"),
    missionValue: document.getElementById("mission-value"),
    missionFill: document.getElementById("mission-fill"),
    startOverlay: document.getElementById("start-overlay"),
    dashboardOverlay: document.getElementById("dashboard-overlay"),
    instructionsOverlay: document.getElementById("instructions-overlay"),
    settingsOverlay: document.getElementById("settings-overlay"),
    exitOverlay: document.getElementById("exit-overlay"),
    pauseOverlay: document.getElementById("pause-overlay"),
    gameoverOverlay: document.getElementById("gameover-overlay"),
    completeOverlay: document.getElementById("complete-overlay"),
    completeStars: document.getElementById("complete-stars"),
    completeTitle: document.getElementById("complete-title"),
    completeSubtitle: document.getElementById("complete-subtitle"),
    completeScore: document.getElementById("complete-score"),
    completeCoins: document.getElementById("complete-coins"),
    completeWaste: document.getElementById("complete-waste"),
    completeSafety: document.getElementById("complete-safety"),
    nextLevelBtn: document.getElementById("next-level-btn"),
    restartFromCompleteBtn: document.getElementById("restart-from-complete-btn"),
    menuFromCompleteBtn: document.getElementById("menu-from-complete-btn"),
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
    tutorialBtn: document.getElementById("tutorial-btn"),
    pollutedBtn: document.getElementById("polluted-btn"),
    heavyBtn: document.getElementById("heavy-btn"),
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
