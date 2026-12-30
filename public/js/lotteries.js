// Chaotic 2D gravity-physics rotating drum lotteries (anti-sniping edition!):
// - No ballistic preview line, launch velocity/angle jitter, upper inner deflector vane
// - Randomized drum motor speed (1.65-2.75 rad/s), random direction (CW/CCW), sinusoidal wobble
// - Central counter-rotating 4-blade windmill spinner + 3 active pop bumpers + JP guard pins
// - Early-lock forbidden (< 1.65s or < 2 obstacle hits) & rim lip-outs
// - Single inner-arena-only CHANCE SHAKE (MAX_NUDGES = 1) with random scatter

const GRAVITY = 560;
const SUBSTEPS = 5;
const MAX_NUDGES = 1;
const LOCK_DURATION = 0.42;
const PEG_RADIUS = 3.5;
const BUMPER_RADIUS = 13;
const DIVIDER_THICKNESS = 2.6;
const DEFAULT_GROW_COLORS = ['crimson', 'aqua', 'fortune'];

const COLOR_MAP = {
  crimson: { bg: '#e62e52', stroke: '#ff9bb0', label: 'CRIMSON', icon: '🔥', short: '赤' },
  aqua: { bg: '#13b6f0', stroke: '#a0eeff', label: 'AQUA', icon: '💧', short: '青' },
  fortune: { bg: '#f2b824', stroke: '#fff2a6', label: 'FORTUNE', icon: '🌟', short: '黄' },
  normal: { bg: '#2f3d68', stroke: '#8ea6e0', label: 'WIN', icon: '🪙', short: 'WIN' },
};

const DRUM_CONFIGS = {
  station: { cx: 340, cy: 268, outerR: 166, hubR: 17, bladeLen: 44, divInnerR: 112, ballR: 12.5, idleOmega: 0.56, innerPegs: 5, innerPegR: 60, outerPegs: 8, outerPegR: 88, bumperR: 72 },
  crimson: { cx: 242, cy: 268, outerR: 152, hubR: 16, bladeLen: 38, divInnerR: 100, ballR: 11.5, idleOmega: 0.85, innerPegs: 4, innerPegR: 54, outerPegs: 7, outerPegR: 79, bumperR: 65 },
  aquaMult: { cx: 340, cy: 268, outerR: 162, hubR: 17, bladeLen: 42, divInnerR: 108, ballR: 11, idleOmega: 0.65, innerPegs: 5, innerPegR: 58, outerPegs: 7, outerPegR: 84, bumperR: 70 },
  aquaWheel: { cx: 340, cy: 268, outerR: 168, hubR: 17, bladeLen: 44, divInnerR: 118, ballR: 9.2, idleOmega: 0.52, innerPegs: 5, innerPegR: 60, outerPegs: 8, outerPegR: 90, bumperR: 74 },
  fortune: { cx: 234, cy: 268, outerR: 144, hubR: 15, bladeLen: 36, divInnerR: 96, ballR: 10, idleOmega: 0.62, innerPegs: 4, innerPegR: 50, outerPegs: 6, outerPegR: 74, bumperR: 62 },
};

export function createInitialPizza() {
  return [
    { kind: 'jpc', color: 'crimson', value: 0 },
    { kind: 'win', color: 'normal', value: 50, growColor: 'crimson' },
    { kind: 'jpc', color: 'aqua', value: 0 },
    { kind: 'win', color: 'normal', value: 30, growColor: 'aqua' },
    { kind: 'jpc', color: 'fortune', value: 0 },
    { kind: 'win', color: 'normal', value: 30, growColor: 'fortune' },
  ];
}

function normalizePizzaSlice(slice, index) {
  if (!slice || typeof slice !== 'object') {
    return createInitialPizza()[index];
  }
  const fallbackGrow = DEFAULT_GROW_COLORS[Math.floor(index / 2) % 3];
  if (slice.kind === 'jpc' && COLOR_MAP[slice.color]) {
    return { kind: 'jpc', color: slice.color, value: 0, upgraded: Boolean(slice.upgraded) };
  }
  return {
    kind: 'win',
    color: 'normal',
    value: typeof slice.value === 'number' && slice.value > 0 ? slice.value : index === 1 ? 50 : 30,
    growColor: COLOR_MAP[slice.growColor] ? slice.growColor : fallbackGrow,
  };
}

function buildObstacles(cfg) {
  const pegs = [];
  for (let i = 0; i < cfg.innerPegs; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / cfg.innerPegs + 0.12;
    pegs.push({ x: Math.cos(a) * cfg.innerPegR, y: Math.sin(a) * cfg.innerPegR, r: PEG_RADIUS });
  }
  for (let i = 0; i < cfg.outerPegs; i++) {
    const a = -Math.PI / 2 + ((i + 0.5) * Math.PI * 2) / cfg.outerPegs;
    pegs.push({ x: Math.cos(a) * cfg.outerPegR, y: Math.sin(a) * cfg.outerPegR, r: PEG_RADIUS });
  }
  // 3 active pop bumpers evenly spaced inside the peg arena
  const bumpers = [];
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3 + Math.PI / 3;
    bumpers.push({ x: Math.cos(a) * cfg.bumperR, y: Math.sin(a) * cfg.bumperR, r: BUMPER_RADIUS, flash: 0 });
  }
  // Fixed upper inner deflector vane that forces launched balls downward into the chaos arena
  const deflector = {
    x0: Math.cos(-Math.PI * 0.36) * (cfg.outerR - 6),
    y0: Math.sin(-Math.PI * 0.36) * (cfg.outerR - 6),
    x1: Math.cos(-Math.PI * 0.25) * (cfg.divInnerR - 14),
    y1: Math.sin(-Math.PI * 0.25) * (cfg.divInnerR - 14),
    r: 3.5,
  };
  return { pegs, bumpers, deflector };
}

function getLaunchState(cfg, power, addJitter = false) {
  const clamped = Math.max(0.15, Math.min(1, power));
  // Spawn clearly INSIDE the chaos arena (well inside divInnerR!) so balls can NEVER
  // start trapped inside an outer pocket compartment!
  let launchAngle = -Math.PI / 2 - 0.28;
  const r = cfg.divInnerR - cfg.ballR - 12;
  let speed = 220 + clamped * 300;
  let dirAngle = Math.PI * 0.5 + 0.42; // downward-right toward spinner & pop bumpers

  if (addJitter) {
    launchAngle += (Math.random() - 0.5) * 0.72; // random top entry slot
    speed *= 0.8 + Math.random() * 0.4; // ±20% mechanical speed jitter
    dirAngle += (Math.random() - 0.5) * 0.95; // ±27° chaotic entry angle
  }

  return {
    x: Math.cos(launchAngle) * r,
    y: Math.sin(launchAngle) * r,
    vx: Math.cos(dirAngle) * speed,
    vy: Math.sin(dirAngle) * speed,
    speed,
    power: clamped,
  };
}

function normalizeAngle(a) {
  const tau = Math.PI * 2;
  return ((a % tau) + tau) % tau;
}

function closestPointOnSegment(px, py, x0, y0, x1, y1) {
  const sx = x1 - x0;
  const sy = y1 - y0;
  const lenSq = sx * sx + sy * sy;
  const t = lenSq > 0.0001 ? Math.max(0, Math.min(1, ((px - x0) * sx + (py - y0) * sy) / lenSq)) : 0;
  return { x: x0 + sx * t, y: y0 + sy * t, t };
}

export class LotteryController {
  constructor(audio, callbacks = {}) {
    this.audio = audio;
    this.callbacks = callbacks;

    this.pizza = createInitialPizza();
    this.pizzaAngle = 0;

    this.state = null;
    this.wheelAngle = 0;
    this.spinnerAngle = 0;
    this.motorOmega = 0.6;
    this.motorDir = 1;
    this.motorPhase = 0;
    this.effects = [];
  }

  isActive() {
    return this.state !== null;
  }

  canStartCharge() {
    return this.state !== null && this.state.phase === 'wait_launch';
  }

  isCharging() {
    return this.state !== null && this.state.phase === 'charging';
  }

  canLaunchBall() {
    return this.canStartCharge() || this.isCharging();
  }

  canNudge() {
    const s = this.state;
    if (!s || s.phase !== 'ball_active' || s.nudgesLeft <= 0 || !s.ball) return false;
    const cfg = this._getDrumConfig(s);
    const curR = Math.hypot(s.ball.x, s.ball.y);
    return curR < cfg.divInnerR - 6 && s.ball.lockTimer === 0;
  }

  getNudgesLeft() {
    return this.state ? this.state.nudgesLeft : 0;
  }

  getChargePower() {
    return this.state ? this.state.chargePower : 0;
  }

  loadPizza(savedPizza) {
    if (Array.isArray(savedPizza) && savedPizza.length === 6) {
      this.pizza = savedPizza.map((s, i) => normalizePizzaSlice(s, i));
    } else {
      this.pizza = createInitialPizza();
    }
  }

  growRandomPizzaSlice(preferredColor = null) {
    const winIndices = this.pizza
      .map((s, idx) => (s.kind === 'win' ? idx : -1))
      .filter((i) => i >= 0);
    if (winIndices.length === 0) return false;
    const idx = winIndices[Math.floor(Math.random() * winIndices.length)];
    const targetColor = preferredColor || this.pizza[idx].growColor || DEFAULT_GROW_COLORS[Math.floor(Math.random() * 3)];
    this.pizza[idx] = { kind: 'jpc', color: targetColor, value: 0, upgraded: true };
    this.callbacks.onPizzaChange?.(this.pizza);
    return true;
  }

  _resetExtraSlicesOfColor(color) {
    const baseIdx = { crimson: 0, aqua: 2, fortune: 4 }[color];
    for (let i = 0; i < 6; i++) {
      if (i !== baseIdx && this.pizza[i].kind === 'jpc' && this.pizza[i].color === color) {
        this.pizza[i] = {
          kind: 'win',
          color: 'normal',
          value: i === 1 ? 50 : 30,
          growColor: color,
        };
      }
    }
    this.callbacks.onPizzaChange?.(this.pizza);
  }

  _getDrumConfig(s = this.state) {
    if (!s) return DRUM_CONFIGS.station;
    if (s.type === 'station') return DRUM_CONFIGS.station;
    if (s.type === 'crimson') return DRUM_CONFIGS.crimson;
    if (s.type === 'aqua') return s.stage === 'mult' ? DRUM_CONFIGS.aquaMult : DRUM_CONFIGS.aquaWheel;
    return DRUM_CONFIGS.fortune;
  }

  _getPocketCount(s = this.state) {
    if (!s) return 6;
    if (s.type === 'station') return this.pizza.length;
    if (s.type === 'crimson') return s.pockets.length;
    if (s.type === 'aqua') return s.stage === 'mult' ? s.multPockets.length : s.wheelPockets.length;
    return s.pockets.length;
  }

  _isHighValuePocket(s, idx) {
    if (s.type === 'station') return this.pizza[idx]?.kind === 'jpc';
    if (s.type === 'crimson') return s.pockets[idx]?.reward === 'jp';
    if (s.type === 'aqua') {
      return s.stage === 'mult' ? s.multPockets[idx] === 3 : s.wheelPockets[idx]?.kind === 'jp';
    }
    return s.pockets[idx] === 'WILD';
  }

  _rollRandomMotor() {
    this.motorDir = Math.random() < 0.5 ? 1 : -1;
    this.motorOmega = 1.65 + Math.random() * 1.1; // 1.65 - 2.75 rad/s
    this.motorPhase = Math.random() * Math.PI * 2;
  }

  startStationChallenge() {
    if (this.state) return;
    const obs = buildObstacles(DRUM_CONFIGS.station);
    this.state = {
      type: 'station',
      phase: 'wait_launch',
      ball: null,
      chargePower: 0.55,
      chargeDir: 1,
      chargeTick: 0,
      nudgesLeft: MAX_NUDGES,
      autoWait: 0,
      resolveTimer: 0,
      nextAction: null,
      bannerText: '',
      lockedIndex: -1,
      ...obs,
    };
    this.wheelAngle = this.pizzaAngle;
    this._rollRandomMotor();
    this.callbacks.onCutin?.('🔮 STATION CHALLENGE!!', 1200);
    this._syncPrompt();
  }

  _enterJackpotChance(color) {
    this._resetExtraSlicesOfColor(color);
    this.audio.playJpcEnter?.();
    this._rollRandomMotor();

    if (color === 'crimson') {
      this.callbacks.onCutin?.('🔥 CRIMSON JP CHANCE!!', 1500);
      this.state = {
        type: 'crimson',
        phase: 'wait_launch',
        counts: { red: 0, gold: 0, purple: 0, blue: 0 },
        pockets: [
          { key: 'red', label: 'JP', color: '#ff2e55', reward: 'jp' },
          { key: 'gold', label: '200', color: '#f2b824', reward: 200 },
          { key: 'purple', label: '100', color: '#a855f7', reward: 100 },
          { key: 'blue', label: '75+🔮', color: '#13b6f0', reward: 75, orb: true },
        ],
        ball: null,
        chargePower: 0.55,
        chargeDir: 1,
        chargeTick: 0,
        nudgesLeft: MAX_NUDGES,
        ballsFired: 0,
        resolveTimer: 0,
        nextAction: null,
        autoWait: 0,
        reachPulse: 0,
        lockedIndex: -1,
        ...buildObstacles(DRUM_CONFIGS.crimson),
      };
    } else if (color === 'aqua') {
      this.callbacks.onCutin?.('💧 AQUA JP CHANCE!!', 1500);
      this.state = {
        type: 'aqua',
        stage: 'mult',
        phase: 'wait_launch',
        mult: 1,
        multPockets: [1, 2, 1, 3, 1, 2],
        wheelPockets: [
          { kind: 'jp', label: 'JP', color: '#18c8ff' },
          { kind: 'win', val: 75, color: '#2b477e' },
          { kind: 'win', val: 100, color: '#1f648e' },
          { kind: 'orb', val: 50, color: '#3b3f8c' },
          { kind: 'win', val: 150, color: '#0d88b5' },
          { kind: 'win', val: 100, color: '#1f648e' },
          { kind: 'win', val: 200, color: '#e6a817' },
          { kind: 'orb', val: 50, color: '#3b3f8c' },
          { kind: 'win', val: 100, color: '#1f648e' },
          { kind: 'win', val: 75, color: '#2b477e' },
          { kind: 'win', val: 150, color: '#0d88b5' },
          { kind: 'orb', val: 50, color: '#3b3f8c' },
        ],
        ball: null,
        chargePower: 0.55,
        chargeDir: 1,
        chargeTick: 0,
        nudgesLeft: MAX_NUDGES,
        resolveTimer: 0,
        nextAction: null,
        autoWait: 0,
        lockedIndex: -1,
        ...buildObstacles(DRUM_CONFIGS.aquaMult),
      };
    } else {
      this.callbacks.onCutin?.('🌟 FORTUNE JP CHANCE!!', 1500);
      const gradeRoll = Math.random();
      let grade = 'STANDARD';
      const opened = new Set([5]);
      if (gradeRoll < 0.2) {
        grade = 'ROYAL GOLD';
        const extras = [1, 3, 7, 9].sort(() => Math.random() - 0.5).slice(0, 2);
        extras.forEach((n) => opened.add(n));
      } else if (gradeRoll < 0.55) {
        grade = 'CHANCE';
        const corners = [1, 3, 7, 9];
        opened.add(corners[Math.floor(Math.random() * corners.length)]);
      }

      this.state = {
        type: 'fortune',
        phase: 'wait_launch',
        grade,
        opened,
        ballsLeft: 4,
        lastHit: null,
        pockets: [1, 2, 3, 4, 6, 7, 8, 'WILD'],
        ball: null,
        chargePower: 0.55,
        chargeDir: 1,
        chargeTick: 0,
        nudgesLeft: MAX_NUDGES,
        resolveTimer: 0,
        nextAction: null,
        autoWait: 0,
        lockedIndex: -1,
        ...buildObstacles(DRUM_CONFIGS.fortune),
      };
    }
    this._syncPrompt();
  }

  _syncPrompt() {
    const s = this.state;
    if (!s) {
      this.callbacks.onPrompt?.(null);
      return;
    }

    let title = '';
    let sub = '';
    const showLaunch = s.phase === 'wait_launch' || s.phase === 'charging';
    const canShake = this.canNudge();

    if (s.type === 'station') title = '🔮 STATION CHALLENGE（2D重力ドラム）';
    else if (s.type === 'crimson') title = s.counts.red === 2 ? '🔥 CRIMSON JP REACH!!' : '🔥 CRIMSON JP CHANCE';
    else if (s.type === 'aqua') title = s.stage === 'mult' ? '💧 AQUA JPC — 1st 倍率ドラム' : `💧 AQUA JPC — 2nd 大型ドラム (×${s.mult})`;
    else title = `🌟 FORTUNE JPC (${s.grade})`;

    if (s.phase === 'charging') {
      sub = `パワー ${Math.round(s.chargePower * 100)}% — 離して発射！`;
    } else if (s.phase === 'wait_launch') {
      if (s.type === 'crimson') sub = `Space 長押し発射！（球数: ${s.ballsFired}）`;
      else if (s.type === 'fortune') sub = `残り ${s.ballsLeft} 球 — Space 長押し発射！`;
      else sub = 'Space 長押しでパワー調整 → 離して発射！';
    } else if (s.phase === 'ball_active') {
      sub = canShake ? `← / → で内側チャンス揺らし（残${s.nudgesLeft}）` : '運命の抽選中...';
    } else {
      sub = s.type === 'fortune' ? s.lastHit || 'ビンゴナンバー抽選中...' : s.bannerText || 'ポケット確定！';
    }

    this.callbacks.onPrompt?.({
      title,
      sub,
      showLaunch,
      charging: s.phase === 'charging',
      power: s.chargePower,
      canNudge: canShake,
      nudgesLeft: s.nudgesLeft,
    });
  }

  startCharge() {
    if (!this.canStartCharge()) return false;
    const s = this.state;
    this.audio.unlock?.();
    s.phase = 'charging';
    s.chargePower = 0.22;
    s.chargeDir = 1;
    s.chargeTick = 0;
    s.autoWait = 0;
    this._syncPrompt();
    return true;
  }

  releaseLaunch() {
    if (!this.isCharging()) return false;
    return this.launchBall(this.state.chargePower);
  }

  launchBall(powerOverride = null) {
    if (!this.canLaunchBall()) return false;
    const s = this.state;
    const cfg = this._getDrumConfig(s);
    const power = powerOverride !== null ? powerOverride : Math.max(0.28, s.chargePower || 0.6);
    const launch = getLaunchState(cfg, power, true); // real mechanical jitter!
    this._rollRandomMotor();

    this.audio.playLaunch?.();
    s.phase = 'ball_active';
    s.nudgesLeft = MAX_NUDGES;
    s.autoWait = 0;
    s.lockedIndex = -1;
    s.ball = {
      x: launch.x,
      y: launch.y,
      vx: launch.vx,
      vy: launch.vy,
      r: cfg.ballR,
      spinAngle: 0,
      trail: [],
      elapsed: 0,
      obstacleHits: 0,
      lockTimer: 0,
      lockPocket: -1,
      cupDwell: 0,
      lastPocket: -1,
      bounceSfxCooldown: 0,
      pegSfxCooldown: 0,
      isOrb: s.type === 'station',
      lastPower: launch.power,
    };

    for (let i = 0; i < 10; i++) {
      this.effects.push({
        x: cfg.cx + launch.x,
        y: cfg.cy + launch.y,
        vx: -launch.vx * (0.08 + Math.random() * 0.14) + (Math.random() - 0.5) * 70,
        vy: -launch.vy * (0.08 + Math.random() * 0.14) + (Math.random() - 0.5) * 70,
        life: 0.28 + Math.random() * 0.15,
        maxLife: 0.43,
        r: 2.5 + Math.random() * 2.5,
        color: '#ffe680',
      });
    }

    this._syncPrompt();
    return true;
  }

  nudge(dir) {
    if (!this.canNudge()) return false;
    const s = this.state;
    const cfg = this._getDrumConfig(s);
    const b = s.ball;
    const d = dir < 0 ? -1 : 1;

    // Single inner-arena "chance shake" with random scatter so outcome remains unpredictable
    s.nudgesLeft -= 1;
    const scatter = (Math.random() - 0.5) * 0.65;
    const baseAng = (d > 0 ? 0 : Math.PI) + scatter;
    const strength = 115 + Math.random() * 45;
    b.vx += Math.cos(baseAng) * strength;
    b.vy += Math.sin(baseAng) * strength - 32;
    this.audio.playNudge?.();

    const bx = cfg.cx + b.x;
    const by = cfg.cy + b.y;
    for (let i = 0; i < 12; i++) {
      this.effects.push({
        x: bx - d * (6 + Math.random() * 14),
        y: by + (Math.random() - 0.5) * 20,
        vx: d * (110 + Math.random() * 120),
        vy: -30 + (Math.random() - 0.5) * 90,
        life: 0.25 + Math.random() * 0.18,
        maxLife: 0.43,
        r: 2 + Math.random() * 3,
        color: '#7ef0ff',
      });
    }

    this._syncPrompt();
    return true;
  }

  _stepBallPhysics(dt) {
    const s = this.state;
    const cfg = this._getDrumConfig(s);
    const b = s.ball;
    const n = this._getPocketCount(s);
    const step = (Math.PI * 2) / n;
    const subDt = dt / SUBSTEPS;

    b.elapsed += dt;
    b.bounceSfxCooldown = Math.max(0, b.bounceSfxCooldown - dt);
    b.pegSfxCooldown = Math.max(0, b.pegSfxCooldown - dt);

    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 10) b.trail.shift();

    for (const bp of s.bumpers) {
      if (bp.flash > 0) bp.flash = Math.max(0, bp.flash - dt * 4.5);
    }

    const canLockNow = b.elapsed >= 1.65 && b.obstacleHits >= 2;
    const prevCanNudge = this.canNudge();

    for (let k = 0; k < SUBSTEPS; k++) {
      // Dynamic motor speed that smoothly slows down after 3.4s so balls settle cleanly in pockets
      const wobble = Math.sin(b.elapsed * 2.1 + this.motorPhase) * 0.25;
      const slowFactor = b.elapsed > 3.4 ? Math.max(0.28, 1 - (b.elapsed - 3.4) * 0.18) : 1;
      const omega = this.motorDir * Math.max(0.45, (this.motorOmega + wobble) * slowFactor);
      const spinnerOmega = -this.motorDir * 2.6 * slowFactor; // counter-rotating windmill spinner!

      this.wheelAngle += omega * subDt;
      this.spinnerAngle += spinnerOmega * subDt;
      if (s.type === 'station') this.pizzaAngle = this.wheelAngle;

      // Progressive damping only inside outer pocket zone (never freeze balls on pegs!)
      const preR = Math.hypot(b.x, b.y);
      let airDrag = 0.11;
      if (preR >= cfg.divInnerR && canLockNow) {
        if (b.elapsed > 3.6) airDrag = 0.65;
        if (b.elapsed > 5.0) airDrag = 1.55;
        if (b.elapsed > 6.6) airDrag = 2.6;
      } else if (preR < cfg.divInnerR && b.elapsed > 4.8 && Math.hypot(b.vx, b.vy) < 70) {
        b.vx += (b.x >= 0 ? 1 : -1) * 115 * subDt;
      }

      b.vy += GRAVITY * subDt;
      b.vx *= Math.max(0, 1 - airDrag * subDt);
      b.vy *= Math.max(0, 1 - airDrag * subDt);

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      const speedNow = Math.hypot(b.vx, b.vy);
      b.spinAngle += ((b.vx >= 0 ? 1 : -1) * speedNow * subDt) / Math.max(8, b.r);

      // 1. Upper inner deflector vane (prevents straight outer-rim gliding!)
      {
        const def = s.deflector;
        const cp = closestPointOnSegment(b.x, b.y, def.x0, def.y0, def.x1, def.y1);
        const dx = b.x - cp.x;
        const dy = b.y - cp.y;
        const dist = Math.hypot(dx, dy);
        const minDist = b.r + def.r;
        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : -0.7;
          const ny = dist > 0.0001 ? dy / dist : 0.7;
          b.x = cp.x + nx * minDist;
          b.y = cp.y + ny * minDist;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 1.68 * vn * nx;
            b.vy -= 1.68 * vn * ny;
            b.obstacleHits += 1;
            if (b.bounceSfxCooldown <= 0) {
              b.bounceSfxCooldown = 0.08;
              this.audio.playBounce?.();
            }
          }
        }
      }

      // 2. Central hub + counter-rotating 4-blade windmill spinner!
      const hubDist = Math.hypot(b.x, b.y);
      const minHub = cfg.hubR + b.r;
      if (hubDist < minHub) {
        let nx = hubDist > 0.0001 ? b.x / hubDist : Math.random() < 0.5 ? -1 : 1;
        let ny = hubDist > 0.0001 ? b.y / hubDist : -0.2;
        if (Math.abs(nx) < 0.14 && ny < -0.4) {
          nx = (Math.random() < 0.5 ? -1 : 1) * 0.32;
          const len = Math.hypot(nx, ny);
          nx /= len;
          ny /= len;
        }
        b.x = nx * minHub;
        b.y = ny * minHub;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 1.72 * vn * nx;
          b.vy -= 1.72 * vn * ny;
          b.obstacleHits += 1;
          if (b.pegSfxCooldown <= 0) {
            b.pegSfxCooldown = 0.075;
            this.audio.playPegHit?.(1.1);
          }
        }
      }
      for (let i = 0; i < 4; i++) {
        const a = this.spinnerAngle + (i * Math.PI) / 2;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        const cp = closestPointOnSegment(b.x, b.y, ux * (cfg.hubR - 4), uy * (cfg.hubR - 4), ux * cfg.bladeLen, uy * cfg.bladeLen);
        const dx = b.x - cp.x;
        const dy = b.y - cp.y;
        const dist = Math.hypot(dx, dy);
        const minDist = b.r + 3;
        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : -uy;
          const ny = dist > 0.0001 ? dy / dist : ux;
          b.x = cp.x + nx * minDist;
          b.y = cp.y + ny * minDist;
          const segR = Math.hypot(cp.x, cp.y);
          const wvx = -uy * spinnerOmega * segR;
          const wvy = ux * spinnerOmega * segR;
          const rvx = b.vx - wvx;
          const rvy = b.vy - wvy;
          const rvn = rvx * nx + rvy * ny;
          if (rvn < 0) {
            b.vx -= 1.82 * rvn * nx;
            b.vy -= 1.82 * rvn * ny;
            b.obstacleHits += 1;
            if (b.pegSfxCooldown <= 0) {
              b.pegSfxCooldown = 0.08;
              this.audio.playPegHit?.(1.2);
            }
          }
        }
      }

      // 3. Active pop bumpers (strong pinball kick + flash!)
      for (const bp of s.bumpers) {
        const dx = b.x - bp.x;
        const dy = b.y - bp.y;
        const dist = Math.hypot(dx, dy);
        const minDist = bp.r + b.r;
        if (dist < minDist) {
          let nx = dist > 0.0001 ? dx / dist : Math.random() < 0.5 ? -1 : 1;
          let ny = dist > 0.0001 ? dy / dist : -1;
          b.x = bp.x + nx * minDist;
          b.y = bp.y + ny * minDist;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 1.75 * vn * nx;
            b.vy -= 1.75 * vn * ny;
          }
          // Pinball bumper active kick (diminishes after 3.8s so balls always exit & finish cleanly!)
          if (b.elapsed < 3.8) {
            const kick = 135 + Math.random() * 55;
            b.vx += nx * kick;
            b.vy += ny * kick;
          }
          b.obstacleHits += 1;
          bp.flash = 1.0;
          if (b.pegSfxCooldown <= 0) {
            b.pegSfxCooldown = 0.09;
            this.audio.playBumperHit?.();
            this.effects.push({
              x: cfg.cx + bp.x,
              y: cfg.cy + bp.y,
              vx: 0,
              vy: 0,
              life: 0.22,
              maxLife: 0.22,
              r: bp.r + 6,
              color: '#ff9bb0',
              ring: true,
            });
          }
        }
      }

      // 4. Fixed brass pegs collision
      for (const peg of s.pegs) {
        const dx = b.x - peg.x;
        const dy = b.y - peg.y;
        const dist = Math.hypot(dx, dy);
        const minDist = peg.r + b.r;
        if (dist < minDist) {
          let nx = dist > 0.0001 ? dx / dist : Math.random() < 0.5 ? -1 : 1;
          let ny = dist > 0.0001 ? dy / dist : -1;
          if (Math.abs(nx) < 0.16 && ny < -0.4) {
            nx = (Math.random() < 0.5 ? -1 : 1) * 0.34;
            const len = Math.hypot(nx, ny);
            nx /= len;
            ny /= len;
          }
          b.x = peg.x + nx * minDist;
          b.y = peg.y + ny * minDist;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const e = b.elapsed > 5.5 ? 0.38 : 0.72;
            b.vx -= (1 + e) * vn * nx;
            b.vy -= (1 + e) * vn * ny;
            if (ny < -0.35 && Math.hypot(b.vx, b.vy) < 60) {
              b.vx += (nx >= 0 ? 1 : -1) * 76;
            }
            b.obstacleHits += 1;
            if (Math.abs(vn) > 55 && b.pegSfxCooldown <= 0) {
              b.pegSfxCooldown = 0.07;
              this.audio.playPegHit?.(Math.min(1, Math.abs(vn) / 300));
              this.effects.push({
                x: cfg.cx + peg.x,
                y: cfg.cy + peg.y,
                vx: 0,
                vy: 0,
                life: 0.16,
                maxLife: 0.16,
                r: 8,
                color: '#fff3a8',
                ring: true,
              });
            }
          }
        }
      }

      // 5. Rotating pocket divider walls + JP/x3 guard pins at high-value mouths!
      const divMinDist = b.r + DIVIDER_THICKNESS;
      for (let i = 0; i < n; i++) {
        const a = this.wheelAngle + i * step;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        const proj = b.x * ux + b.y * uy;
        const segR = Math.max(cfg.divInnerR, Math.min(cfg.outerR, proj));
        const px = ux * segR;
        const py = uy * segR;
        const dx = b.x - px;
        const dy = b.y - py;
        const dist = Math.hypot(dx, dy);

        if (dist < divMinDist) {
          let nx = dist > 0.0001 ? dx / dist : -uy;
          let ny = dist > 0.0001 ? dy / dist : ux;
          if (proj < cfg.divInnerR && Math.abs(dx * (-uy) + dy * ux) < 1.2) {
            const side = Math.random() < 0.5 ? -1 : 1;
            nx = -uy * side * 0.45 + nx * 0.55;
            ny = ux * side * 0.45 + ny * 0.55;
            const len = Math.hypot(nx, ny);
            nx /= len;
            ny /= len;
          }
          b.x = px + nx * divMinDist;
          b.y = py + ny * divMinDist;

          const wallVx = -uy * omega * segR;
          const wallVy = ux * omega * segR;
          const rvx = b.vx - wallVx;
          const rvy = b.vy - wallVy;
          const rvn = rvx * nx + rvy * ny;
          if (rvn < 0) {
            const e = !canLockNow ? 0.62 : b.elapsed > 5.0 ? 0.22 : 0.42;
            b.vx -= (1 + e) * rvn * nx;
            b.vy -= (1 + e) * rvn * ny;
            b.vx += (wallVx - b.vx) * 0.1;
            b.vy += (wallVy - b.vy) * 0.1;
            b.obstacleHits += 1;
            if (Math.abs(rvn) > 85 && b.bounceSfxCooldown <= 0) {
              b.bounceSfxCooldown = 0.085;
              this.audio.playBounce?.();
            }
          }
        }

        // Guard pin near the mouth center of high-value pockets (JP / x3 / WILD)
        if (this._isHighValuePocket(s, i)) {
          const ga = a + step * 0.5;
          const gr = cfg.divInnerR - 2;
          const gx = Math.cos(ga) * gr;
          const gy = Math.sin(ga) * gr;
          const gdx = b.x - gx;
          const gdy = b.y - gy;
          const gdist = Math.hypot(gdx, gdy);
          const gmin = b.r + 3.2;
          if (gdist < gmin) {
            const gnx = gdist > 0.0001 ? gdx / gdist : Math.cos(ga);
            const gny = gdist > 0.0001 ? gdy / gdist : Math.sin(ga);
            b.x = gx + gnx * gmin;
            b.y = gy + gny * gmin;
            const gwx = -Math.sin(ga) * omega * gr;
            const gwy = Math.cos(ga) * omega * gr;
            const rvn = (b.vx - gwx) * gnx + (b.vy - gwy) * gny;
            if (rvn < 0) {
              b.vx -= 1.65 * rvn * gnx;
              b.vy -= 1.65 * rvn * gny;
              b.obstacleHits += 1;
              if (b.pegSfxCooldown <= 0) {
                b.pegSfxCooldown = 0.08;
                this.audio.playPegHit?.(1.0);
              }
            }
          }
        }
      }

      // 6. Outer rotating drum rim constraint (lip-out bounce when fast!)
      const rDist = Math.hypot(b.x, b.y);
      const maxR = cfg.outerR - b.r - 2;
      if (rDist > maxR) {
        const nx = rDist > 0.0001 ? b.x / rDist : 0;
        const ny = rDist > 0.0001 ? b.y / rDist : 1;
        b.x = nx * maxR;
        b.y = ny * maxR;

        const tx = -ny;
        const ty = nx;
        const wheelSpeed = omega * maxR;
        const vn = b.vx * nx + b.vy * ny;
        const vt = b.vx * tx + b.vy * ty;
        if (vn > 0) {
          const e = !canLockNow ? 0.56 : b.elapsed > 5.2 ? 0.22 : 0.44;
          const newVt = vt + (wheelSpeed - vt) * (b.elapsed > 4.5 ? 0.22 : 0.08);
          b.vx = newVt * tx - e * vn * nx;
          b.vy = newVt * ty - e * vn * ny;
          if (vn > 85 && b.bounceSfxCooldown <= 0) {
            b.bounceSfxCooldown = 0.09;
            this.audio.playBounce?.();
          }
        }
      }

      // 7. Pocket cup retention & honest lock detection (forbidden before 1.65s / 2 hits!)
      const curR = Math.hypot(b.x, b.y);
      const ballAng = Math.atan2(b.y, b.x);
      const relAng = normalizeAngle(ballAng - this.wheelAngle);
      const pIdx = Math.floor(relAng / step) % n;

      if (canLockNow && curR > cfg.divInnerR + b.r * 0.4) {
        if (pIdx === b.lastPocket) {
          b.cupDwell += subDt;
        } else {
          b.lastPocket = pIdx;
          b.cupDwell = 0;
          b.lockTimer = 0;
        }

        const cupAngle = this.wheelAngle + (pIdx + 0.5) * step;
        const cupR = cfg.outerR - b.r - 4;
        const cupX = Math.cos(cupAngle) * cupR;
        const cupY = Math.sin(cupAngle) * cupR;
        const wheelVx = -Math.sin(cupAngle) * omega * cupR;
        const wheelVy = Math.cos(cupAngle) * omega * cupR;
        const relSpeed = Math.hypot(b.vx - wheelVx, b.vy - wheelVy);

        const inLowerHalf = b.y > -20;
        const forceSeat = b.elapsed > 6.5 && curR > cfg.divInnerR;
        const cupActive =
          forceSeat ||
          (curR > cfg.outerR - b.r - 24 && relSpeed < 220 && (inLowerHalf || b.cupDwell > 0.24 || b.elapsed > 3.8));

        if (cupActive) {
          const pull = forceSeat ? 16 : b.elapsed > 4.0 ? 10.5 : 5.2;
          const damp = forceSeat ? 10.5 : b.elapsed > 4.0 ? 6.5 : 3.2;
          b.vx += (cupX - b.x) * pull * subDt;
          b.vy += (cupY - b.y) * pull * subDt;
          b.vx += (wheelVx - b.vx) * Math.min(1, damp * subDt);
          b.vy += (wheelVy - b.vy) * Math.min(1, damp * subDt);
        }

        const cupDist = Math.hypot(cupX - b.x, cupY - b.y);
        if (forceSeat || (cupDist < Math.max(22, b.r * 2.1) && relSpeed < (b.elapsed > 3.8 ? 165 : 105))) {
          b.lockPocket = pIdx;
          b.lockTimer += subDt;
          s.lockedIndex = pIdx;
          if (b.lockTimer > 0.14) {
            b.x += (cupX - b.x) * Math.min(1, 15 * subDt);
            b.y += (cupY - b.y) * Math.min(1, 15 * subDt);
          }
        } else if (b.lockTimer > 0) {
          b.lockTimer = Math.max(0, b.lockTimer - subDt * 2.4);
          if (b.lockTimer === 0) s.lockedIndex = -1;
        }
      } else {
        b.cupDwell = 0;
        b.lockTimer = 0;
        b.lastPocket = -1;
        s.lockedIndex = -1;
      }
    }

    if (this.canNudge() !== prevCanNudge) {
      this._syncPrompt();
    }

    // Extreme safety guard (guaranteed finish even under wildest chaos)
    if (b.elapsed > 9.0 && b.lockTimer < LOCK_DURATION) {
      const ballAng = Math.atan2(b.y, b.x);
      const relAng = normalizeAngle(ballAng - this.wheelAngle);
      const pIdx = Math.floor(relAng / step) % n;
      const cupAngle = this.wheelAngle + (pIdx + 0.5) * step;
      const cupR = cfg.outerR - b.r - 4;
      b.x = Math.cos(cupAngle) * cupR;
      b.y = Math.sin(cupAngle) * cupR;
      b.lockPocket = pIdx;
      b.lockTimer = LOCK_DURATION;
      s.lockedIndex = pIdx;
    }

    if (b.lockPocket >= 0 && b.lockTimer >= LOCK_DURATION) {
      this._resolveBall(b.lockPocket);
    }
  }

  update(dt, autoPlay = false) {
    this.effects = this.effects.filter((ef) => {
      ef.life -= dt;
      ef.x += ef.vx * dt;
      ef.y += ef.vy * dt;
      ef.vx *= 0.94;
      ef.vy *= 0.94;
      return ef.life > 0;
    });

    const s = this.state;
    if (!s) {
      this.wheelAngle += dt * 0.42;
      this.spinnerAngle -= dt * 0.9;
      this.pizzaAngle = this.wheelAngle;
      return;
    }

    const cfg = this._getDrumConfig(s);
    if (s.phase !== 'ball_active') {
      this.wheelAngle += dt * cfg.idleOmega * this.motorDir;
      this.spinnerAngle -= dt * 1.4 * this.motorDir;
      if (s.type === 'station') this.pizzaAngle = this.wheelAngle;
    }

    if (s.type === 'crimson' && s.counts.red === 2) {
      s.reachPulse += dt * 7;
    }

    if (s.phase === 'wait_launch' && autoPlay) {
      s.autoWait += dt;
      if (s.autoWait >= 0.75) {
        this.launchBall(0.35 + Math.random() * 0.6);
      }
      return;
    }

    if (s.phase === 'charging') {
      s.chargePower += s.chargeDir * dt * 1.35;
      if (s.chargePower >= 1) {
        s.chargePower = 1;
        s.chargeDir = -1;
      } else if (s.chargePower <= 0.15) {
        s.chargePower = 0.15;
        s.chargeDir = 1;
      }
      s.chargeTick += dt;
      if (s.chargeTick >= 0.085) {
        s.chargeTick = 0;
        this.audio.playChargeTick?.(s.chargePower);
      }
      this._syncPrompt();
      return;
    }

    if (s.phase === 'ball_active' && s.ball) {
      this._stepBallPhysics(dt);
      return;
    }

    if (s.phase === 'pause') {
      if (s.ball && s.lockedIndex >= 0) {
        const n = this._getPocketCount(s);
        const step = (Math.PI * 2) / n;
        const cupAngle = this.wheelAngle + (s.lockedIndex + 0.5) * step;
        const cupR = cfg.outerR - s.ball.r - 4;
        s.ball.x = Math.cos(cupAngle) * cupR;
        s.ball.y = Math.sin(cupAngle) * cupR;
      }

      s.resolveTimer -= dt;
      if (s.resolveTimer <= 0) {
        if (s.nextAction) {
          const fn = s.nextAction;
          s.nextAction = null;
          fn();
        } else {
          this.state = null;
          this._syncPrompt();
          this.callbacks.onEnd?.();
        }
      }
    }
  }

  _resolveBall(idx) {
    const s = this.state;

    if (s.type === 'station') {
      const slice = this.pizza[idx];
      if (!slice) return;
      if (slice.kind === 'jpc') {
        this.audio.playPocket?.(true);
        const info = COLOR_MAP[slice.color];
        s.bannerText = `${info.icon} ${info.label} JPC ポケット入賞!!`;
        s.phase = 'pause';
        s.resolveTimer = 1.0;
        s.nextAction = () => {
          this._enterJackpotChance(slice.color);
        };
        this._syncPrompt();
        return;
      }

      const winAmt = slice.value || 30;
      const growColor = slice.growColor || DEFAULT_GROW_COLORS[Math.floor(idx / 2) % 3];
      const info = COLOR_MAP[growColor];
      this.audio.playUpgrade?.();
      this.callbacks.onAwardMedals?.(winAmt, false);
      this.pizza[idx] = { kind: 'jpc', color: growColor, value: 0, upgraded: true };
      this.callbacks.onPizzaChange?.(this.pizza);
      this.callbacks.onCutin?.(`+${winAmt}枚 ＆ ${info.icon} ${info.label} JPC に昇格!`, 1450);
      this.callbacks.onLog?.(`SC確定: +${winAmt}枚 ＆ ポケット#${idx + 1}が ${info.label} JPC 枠に進化！`);
      s.bannerText = `+${winAmt}枚 ＆ ${info.icon} ${info.label} JPC へ昇格！`;
      s.phase = 'pause';
      s.resolveTimer = 1.25;
      this._syncPrompt();
      return;
    }

    if (s.type === 'crimson') {
      const p = s.pockets[idx];
      s.ballsFired += 1;
      s.counts[p.key] += 1;

      if (s.counts[p.key] >= 3) {
        if (p.reward === 'jp') {
          const jpAmt = this.callbacks.onGetJp?.('crimson') ?? 1000;
          this.callbacks.onJackpotWin?.('crimson', jpAmt);
          this.state = null;
          this._syncPrompt();
          return;
        }
        this.audio.playPocket?.(true);
        this.callbacks.onAwardMedals?.(p.reward, false);
        if (p.orb) this.callbacks.onAwardOrb?.();
        s.bannerText = `${p.label} 3球達成! +${p.reward}枚${p.orb ? ' + 🔮ORB' : ''}`;
        this.callbacks.onCutin?.(`CRIMSON JPC: +${p.reward}${p.orb ? ' + 🔮ORB' : ''}`, 1300);
        this.callbacks.onLog?.(`CRIMSON JPC 終了: ${p.reward} 枚${p.orb ? ' + オーブ' : ''} 獲得`);
        s.phase = 'pause';
        s.resolveTimer = 1.15;
        this._syncPrompt();
        return;
      }

      if (p.key === 'red' && s.counts.red === 2) {
        this.audio.playCrimsonReach?.();
        this.callbacks.onCutin?.('🔥 CRIMSON JP REACH!!', 1100);
      } else {
        this.audio.playPocket?.(false);
      }

      s.bannerText = `${p.label} 入賞！(${s.counts[p.key]}/3)`;
      s.phase = 'pause';
      s.resolveTimer = 0.72;
      s.nextAction = () => {
        s.phase = 'wait_launch';
        s.ball = null;
        s.lockedIndex = -1;
        this._rollRandomMotor();
        this._syncPrompt();
      };
      this._syncPrompt();
      return;
    }

    if (s.type === 'aqua') {
      if (s.stage === 'mult') {
        s.mult = s.multPockets[idx];
        this.audio.playUpgrade?.();
        s.bannerText = `×${s.mult} 倍率確定!!`;
        this.callbacks.onCutin?.(`×${s.mult} 倍率確定!!`, 1150);
        s.phase = 'pause';
        s.resolveTimer = 1.05;
        s.nextAction = () => {
          s.stage = 'wheel';
          s.phase = 'wait_launch';
          s.ball = null;
          s.lockedIndex = -1;
          Object.assign(s, buildObstacles(DRUM_CONFIGS.aquaWheel));
          this._rollRandomMotor();
          this._syncPrompt();
        };
        this._syncPrompt();
        return;
      }

      const p = s.wheelPockets[idx];
      if (p.kind === 'jp') {
        const base = this.callbacks.onGetJp?.('aqua') ?? 1200;
        const jpAmt = base * s.mult;
        this.callbacks.onJackpotWin?.('aqua', jpAmt, `倍率 ×${s.mult}!!`);
        this.state = null;
        this._syncPrompt();
        return;
      }
      const medals = p.val * s.mult;
      this.audio.playPocket?.(true);
      this.callbacks.onAwardMedals?.(medals, false);
      if (p.kind === 'orb') this.callbacks.onAwardOrb?.();
      s.bannerText = `AQUA JPC: +${medals}枚${p.kind === 'orb' ? ' + 🔮ORB' : ''}`;
      this.callbacks.onCutin?.(`AQUA JPC: +${medals}${p.kind === 'orb' ? ' + 🔮ORB' : ''}`, 1300);
      this.callbacks.onLog?.(`AQUA JPC (×${s.mult}) 終了: +${medals} 枚 獲得`);
      s.phase = 'pause';
      s.resolveTimer = 1.15;
      this._syncPrompt();
      return;
    }

    if (s.type === 'fortune') {
      const val = s.pockets[idx];
      s.ballsLeft -= 1;

      if (val === 'WILD') {
        const closed = [1, 2, 3, 4, 6, 7, 8, 9].filter((n) => !s.opened.has(n));
        if (closed.length > 0) {
          const picked = closed[Math.floor(Math.random() * closed.length)];
          s.opened.add(picked);
          s.lastHit = `★ WILD! マス [${picked}] 開放！`;
        }
        this.audio.playUpgrade?.();
      } else if (s.opened.has(val)) {
        this.callbacks.onAwardMedals?.(30, false);
        const closed = [1, 2, 3, 4, 6, 7, 8, 9].filter((n) => !s.opened.has(n));
        if (closed.length > 0) {
          const picked = closed[Math.floor(Math.random() * closed.length)];
          s.opened.add(picked);
          s.lastHit = `[${val}] 重複 +30! 救済で [${picked}] 開放！`;
        } else {
          s.lastHit = `[${val}] 重複 +30 BONUS!`;
        }
        this.audio.playPocket?.(false);
      } else {
        s.opened.add(val);
        s.lastHit = `マス [${val}] 開放！`;
        this.audio.playPocket?.(false);
      }

      const lines = this._countBingoLines(s.opened);
      const isJp = lines >= 3 || (s.grade === 'ROYAL GOLD' && lines >= 2 && s.ballsLeft === 0);

      if (isJp) {
        const jpAmt = this.callbacks.onGetJp?.('fortune') ?? 1500;
        this.callbacks.onJackpotWin?.('fortune', jpAmt, `${lines} LINES BINGO!!`);
        this.state = null;
        this._syncPrompt();
        return;
      }

      if (s.ballsLeft <= 0) {
        const rewardTable = [100, 200, 400, 400];
        const medals = rewardTable[Math.min(3, lines)];
        this.audio.playPocket?.(true);
        this.callbacks.onAwardMedals?.(medals, false);
        this.callbacks.onCutin?.(`${lines} LINE: +${medals} 枚`, 1300);
        this.callbacks.onLog?.(`FORTUNE JPC 終了: ${lines} LINE / +${medals} 枚 獲得`);
        s.phase = 'pause';
        s.resolveTimer = 1.25;
        this._syncPrompt();
        return;
      }

      s.phase = 'pause';
      s.resolveTimer = 0.72;
      s.nextAction = () => {
        s.phase = 'wait_launch';
        s.ball = null;
        s.lockedIndex = -1;
        this._rollRandomMotor();
        this._syncPrompt();
      };
      this._syncPrompt();
    }
  }

  _countBingoLines(opened) {
    const lines = [
      [1, 2, 3], [4, 5, 6], [7, 8, 9],
      [1, 4, 7], [2, 5, 8], [3, 6, 9],
      [1, 5, 9], [3, 5, 7],
    ];
    let count = 0;
    for (const line of lines) {
      if (line.every((n) => opened.has(n))) count += 1;
    }
    return count;
  }

  renderPizza(ctx, size = 210) {
    const r = size * 0.44;
    const cx = size / 2;
    const cy = size / 2;
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.pizzaAngle);

    const sliceAngle = (Math.PI * 2) / 6;
    for (let i = 0; i < 6; i++) {
      const s = this.pizza[i];
      const a0 = i * sliceAngle;
      const a1 = a0 + sliceAngle;
      const info = s.kind === 'jpc' ? COLOR_MAP[s.color] : COLOR_MAP.normal;
      const growInfo = s.kind === 'win' ? COLOR_MAP[s.growColor || DEFAULT_GROW_COLORS[Math.floor(i / 2) % 3]] : null;

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fillStyle = info.bg;
      ctx.fill();
      ctx.strokeStyle = growInfo ? growInfo.stroke : '#fff3be';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.save();
      ctx.rotate(a0 + sliceAngle / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      if (s.kind === 'jpc') {
        ctx.font = '900 13px sans-serif';
        ctx.fillText(info.icon, r * 0.62, -6);
        ctx.font = '900 9px Orbitron, sans-serif';
        ctx.fillText('JPC', r * 0.62, 10);
      } else {
        ctx.font = '900 12px Orbitron, sans-serif';
        ctx.fillText(`${s.value}`, r * 0.62, -7);
        ctx.font = '700 8px sans-serif';
        ctx.fillStyle = growInfo.stroke;
        ctx.fillText(`→${growInfo.icon}`, r * 0.62, 9);
      }
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#151b38';
    ctx.fill();
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe680';
    ctx.font = '900 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♛', 0, 1);

    ctx.restore();
  }

  renderStageOverlay(ctx) {
    const s = this.state;
    if (!s) return;

    const cfg = this._getDrumConfig(s);
    ctx.save();

    const bg = ctx.createRadialGradient(cfg.cx, cfg.cy, 30, cfg.cx, cfg.cy, 440);
    if (s.type === 'crimson') {
      bg.addColorStop(0, 'rgba(130, 14, 42, 0.96)');
      bg.addColorStop(1, 'rgba(20, 6, 16, 0.98)');
    } else if (s.type === 'aqua') {
      bg.addColorStop(0, 'rgba(8, 86, 138, 0.96)');
      bg.addColorStop(1, 'rgba(5, 16, 36, 0.98)');
    } else if (s.type === 'fortune') {
      bg.addColorStop(0, 'rgba(116, 78, 12, 0.96)');
      bg.addColorStop(1, 'rgba(18, 14, 8, 0.98)');
    } else {
      bg.addColorStop(0, 'rgba(34, 44, 108, 0.96)');
      bg.addColorStop(1, 'rgba(8, 12, 30, 0.98)');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 680, 500);

    if (s.type === 'crimson' && s.counts.red === 2) {
      const a = 0.14 + Math.abs(Math.sin(s.reachPulse)) * 0.18;
      ctx.fillStyle = `rgba(255, 32, 72, ${a})`;
      ctx.fillRect(0, 0, 680, 500);
    }

    let slices = [];
    let compactText = false;
    if (s.type === 'station') {
      slices = this.pizza.map((sl, i) => {
        if (sl.kind === 'jpc') {
          const info = COLOR_MAP[sl.color];
          return { label: `${info.icon}\nJPC`, bg: info.bg, stroke: info.stroke };
        }
        const growColor = sl.growColor || DEFAULT_GROW_COLORS[Math.floor(i / 2) % 3];
        const gInfo = COLOR_MAP[growColor];
        return { label: `${sl.value}\n→${gInfo.icon}JPC`, bg: COLOR_MAP.normal.bg, stroke: gInfo.stroke };
      });
    } else if (s.type === 'crimson') {
      slices = s.pockets.map((p) => ({ label: p.label, bg: p.color, stroke: '#fff' }));
    } else if (s.type === 'aqua') {
      if (s.stage === 'mult') {
        slices = s.multPockets.map((m) => ({
          label: `×${m}`,
          bg: m === 3 ? '#ff8f1f' : m === 2 ? '#15b8f0' : '#26386e',
          stroke: m === 3 ? '#fff2a6' : '#a8efff',
        }));
      } else {
        const aquaJp = (this.callbacks.onGetJp?.('aqua') ?? 1200) * s.mult;
        compactText = true;
        slices = s.wheelPockets.map((p) => ({
          label: p.kind === 'jp' ? `JP\n${aquaJp}` : p.kind === 'orb' ? `${p.val * s.mult}+🔮` : `${p.val * s.mult}`,
          bg: p.color,
          stroke: p.kind === 'jp' ? '#fff7b0' : '#bceeff',
        }));
      }
    } else if (s.type === 'fortune') {
      slices = s.pockets.map((v) => ({
        label: v === 'WILD' ? '★' : String(v),
        bg: v === 'WILD' ? '#c83eff' : s.opened.has(v) ? '#2f3e60' : '#d99a12',
        stroke: '#fff3ba',
      }));
    }

    this._drawGravityDrum(ctx, cfg, slices, s, compactText);

    if (s.type === 'crimson') this._drawCrimsonBoard(ctx, 434, 134, s);
    else if (s.type === 'fortune') this._drawBingoCard(ctx, 416, 130, s);

    if (s.phase === 'ball_active' || s.phase === 'wait_launch' || s.phase === 'charging') {
      this._drawNudgeHud(ctx, 18, 456, s.nudgesLeft, this.canNudge());
    }

    for (const ef of this.effects) {
      const a = Math.max(0, ef.life / ef.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      if (ef.ring) {
        ctx.strokeStyle = ef.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ef.x, ef.y, ef.r * (1.85 - a), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = ef.color;
        ctx.beginPath();
        ctx.arc(ef.x, ef.y, ef.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _drawGravityDrum(ctx, cfg, slices, s, compactText) {
    const { cx, cy, outerR, hubR, bladeLen, divInnerR } = cfg;
    const n = slices.length;
    const step = (Math.PI * 2) / n;

    ctx.save();
    ctx.translate(cx, cy);

    // Outer metallic drum housing
    ctx.beginPath();
    ctx.arc(0, 0, outerR + 14, 0, Math.PI * 2);
    ctx.fillStyle = '#0c122a';
    ctx.fill();
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Inner glass arena
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, Math.PI * 2);
    const arenaGrad = ctx.createRadialGradient(0, -40, 18, 0, 0, outerR);
    arenaGrad.addColorStop(0, '#222d5a');
    arenaGrad.addColorStop(0.65, '#121836');
    arenaGrad.addColorStop(1, '#090d20');
    ctx.fillStyle = arenaGrad;
    ctx.fill();

    // Spinning outer pocket ring + dividers + high-value guard pins
    ctx.save();
    ctx.rotate(this.wheelAngle);

    for (let i = 0; i < n; i++) {
      const a0 = i * step;
      const a1 = a0 + step;
      const sl = slices[i];
      const isLocked = s.lockedIndex === i;

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, divInnerR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = sl.bg;
      ctx.globalAlpha = isLocked ? 0.34 : 0.14;
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(0, 0, outerR, a0, a1);
      ctx.arc(0, 0, divInnerR, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = sl.bg;
      ctx.fill();
      ctx.strokeStyle = isLocked ? '#ffffff' : sl.stroke || '#fff';
      ctx.lineWidth = isLocked ? 4 : 1.8;
      ctx.stroke();

      const cupAng = a0 + step / 2;
      const cupR = outerR - cfg.ballR - 4;
      ctx.beginPath();
      ctx.arc(Math.cos(cupAng) * cupR, Math.sin(cupAng) * cupR, Math.max(8, cfg.ballR * 0.85), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.fill();

      ctx.save();
      ctx.rotate(cupAng);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = compactText ? '900 10px Orbitron, sans-serif' : '900 12px Orbitron, Noto Sans JP, sans-serif';
      const lines = sl.label.split('\n');
      const labelR = divInnerR + 22;
      if (lines.length === 1) {
        ctx.fillText(lines[0], labelR, 0);
      } else {
        ctx.fillText(lines[0], labelR, -7);
        ctx.fillText(lines[1], labelR, 8);
      }
      ctx.restore();
    }

    // Physical brass divider walls & JP guard pins
    for (let i = 0; i < n; i++) {
      const a = i * step;
      const x0 = Math.cos(a) * divInnerR;
      const y0 = Math.sin(a) * divInnerR;
      const x1 = Math.cos(a) * outerR;
      const y1 = Math.sin(a) * outerR;
      ctx.strokeStyle = '#fff2b2';
      ctx.lineWidth = DIVIDER_THICKNESS * 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.strokeStyle = '#b87612';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      if (this._isHighValuePocket(s, i)) {
        const ga = a + step * 0.5;
        const gr = divInnerR - 2;
        ctx.fillStyle = '#fff6c2';
        ctx.strokeStyle = '#ff3b5c';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(Math.cos(ga) * gr, Math.sin(ga) * gr, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    // Fixed upper inner deflector vane
    const def = s.deflector;
    ctx.strokeStyle = '#ffe680';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(def.x0, def.y0);
    ctx.lineTo(def.x1, def.y1);
    ctx.stroke();
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(def.x0, def.y0);
    ctx.lineTo(def.x1, def.y1);
    ctx.stroke();

    // Fixed brass pegs
    for (const peg of s.pegs) {
      const pg = ctx.createRadialGradient(peg.x - 1.5, peg.y - 1.5, 0.5, peg.x, peg.y, peg.r);
      pg.addColorStop(0, '#fff9d6');
      pg.addColorStop(0.55, '#f2be35');
      pg.addColorStop(1, '#7a4906');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(peg.x, peg.y, peg.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3 Active Pop Bumpers
    for (const bp of s.bumpers) {
      ctx.save();
      ctx.shadowColor = bp.flash > 0 ? '#fff6a8' : '#ff3b5c';
      ctx.shadowBlur = bp.flash > 0 ? 22 : 10;
      const bg = ctx.createRadialGradient(bp.x - 4, bp.y - 4, 2, bp.x, bp.y, bp.r);
      if (bp.flash > 0.1) {
        bg.addColorStop(0, '#ffffff');
        bg.addColorStop(0.5, '#ffe066');
        bg.addColorStop(1, '#ff3b5c');
      } else {
        bg.addColorStop(0, '#ff9bb0');
        bg.addColorStop(0.6, '#d62246');
        bg.addColorStop(1, '#5e0a24');
      }
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, bp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff3be';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Counter-rotating 4-blade windmill spinner + central hub
    ctx.save();
    ctx.rotate(this.spinnerAngle);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#ffe066';
      ctx.strokeStyle = '#9e5d06';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(hubR - 5, -4, bladeLen - hubR + 5, 8, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    const hubGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, hubR);
    hubGrad.addColorStop(0, '#4458a8');
    hubGrad.addColorStop(1, '#101533');
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff2a6';
    ctx.font = '900 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♛', 0, 1);

    // Shooter ball & power bar (NO ballistic preview line!)
    if (s.phase === 'wait_launch' || s.phase === 'charging') {
      this._drawShooterNoPreview(ctx, cfg, s.chargePower, s.phase === 'charging');
    }

    if (s.ball) {
      const b = s.ball;
      for (let i = 0; i < b.trail.length; i++) {
        const pt = b.trail[i];
        const ratio = (i + 1) / b.trail.length;
        ctx.globalAlpha = ratio * 0.28;
        ctx.fillStyle = b.isOrb ? '#56e6ff' : '#dbe8ff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, b.r * (0.45 + ratio * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      this._drawPhysicsBall(ctx, b);

      if (b.lockTimer > 0 && b.lockPocket >= 0) {
        const pct = Math.min(1, b.lockTimer / LOCK_DURATION);
        ctx.strokeStyle = '#fff3a8';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + 6, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawShooterNoPreview(ctx, cfg, power, charging) {
    const launch = getLaunchState(cfg, power, false);

    ctx.save();
    ctx.shadowColor = charging ? '#ffae00' : '#fff';
    ctx.shadowBlur = charging ? 18 : 10;
    ctx.fillStyle = charging ? '#ffe680' : '#e8f4ff';
    ctx.beginPath();
    ctx.arc(launch.x, launch.y, cfg.ballR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const barStart = -Math.PI * 0.72;
    const barSpan = Math.PI * 0.44;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, cfg.outerR + 24, barStart, barStart + barSpan);
    ctx.stroke();

    const pGrad = ctx.createLinearGradient(-100, -cfg.outerR, 100, -cfg.outerR);
    pGrad.addColorStop(0, '#36d9ff');
    pGrad.addColorStop(0.55, '#ffe066');
    pGrad.addColorStop(1, '#ff3b5c');
    ctx.strokeStyle = pGrad;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, cfg.outerR + 24, barStart, barStart + barSpan * power);
    ctx.stroke();
  }

  _drawPhysicsBall(ctx, b) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.shadowColor = b.isOrb ? '#38d9ff' : '#fff';
    ctx.shadowBlur = b.isOrb ? 18 : 14;

    const g = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.3, 1.5, 0, 0, b.r);
    if (b.isOrb) {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, '#86f2ff');
      g.addColorStop(0.75, '#0f8cff');
      g.addColorStop(1, '#0c2378');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#e0ebff');
      g.addColorStop(1, '#5878a8');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.rotate(b.spinAngle);
    ctx.strokeStyle = b.isOrb ? 'rgba(255, 240, 150, 0.8)' : 'rgba(25, 42, 86, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, b.r * 0.62, 0, Math.PI * 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, b.r * 0.62, Math.PI, Math.PI * 1.9);
    ctx.stroke();

    ctx.restore();
  }

  _drawNudgeHud(ctx, x, y, nudgesLeft, active) {
    ctx.save();
    ctx.fillStyle = active ? 'rgba(18, 36, 78, 0.9)' : 'rgba(10, 14, 30, 0.65)';
    ctx.strokeStyle = active ? '#7ef0ff' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, 162, 30, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = active ? '#9ceeff' : '#9eb0d6';
    ctx.font = '900 10.5px Orbitron, Noto Sans JP, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎲 SHAKE', x + 10, y + 15);

    for (let i = 0; i < MAX_NUDGES; i++) {
      ctx.beginPath();
      ctx.arc(x + 114 + i * 22, y + 15, 7, 0, Math.PI * 2);
      ctx.fillStyle = i < nudgesLeft && active ? '#38d9ff' : i < nudgesLeft ? '#7fa8d8' : 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.strokeStyle = i < nudgesLeft ? '#e6fcff' : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCrimsonBoard(ctx, x, y, s) {
    const jpVal = this.callbacks.onGetJp?.('crimson') ?? 1000;
    ctx.fillStyle = 'rgba(10, 10, 24, 0.85)';
    ctx.strokeStyle = 'rgba(255, 130, 155, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, 224, 260, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff9bb0';
    ctx.font = '900 12px Orbitron, Noto Sans JP, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('3球先取で獲得!!', x + 112, y + 26);

    const rows = [
      { key: 'red', label: `JP ${jpVal}`, color: '#ff2e55' },
      { key: 'gold', label: '200 WIN', color: '#f2b824' },
      { key: 'purple', label: '100 WIN', color: '#a855f7' },
      { key: 'blue', label: '75 + 🔮', color: '#13b6f0' },
    ];
    rows.forEach((row, i) => {
      const ry = y + 66 + i * 48;
      ctx.fillStyle = '#fff';
      ctx.font = '900 13px Orbitron, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(row.label, x + 18, ry);
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(x + 140 + k * 24, ry - 4, 9, 0, Math.PI * 2);
        const lit = k < s.counts[row.key];
        ctx.fillStyle = lit ? row.color : 'rgba(255,255,255,0.14)';
        ctx.fill();
        ctx.strokeStyle = lit ? '#fff' : 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    });
  }

  _drawBingoCard(ctx, x, y, s) {
    const lines = this._countBingoLines(s.opened);
    ctx.fillStyle = 'rgba(12, 14, 30, 0.88)';
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, 232, 276, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffe680';
    ctx.font = '900 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${s.grade} / ${lines} LINE`, x + 116, y + 24);

    const cell = 58;
    const gap = 8;
    const startX = x + 21;
    const startY = y + 40;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const num = r * 3 + c + 1;
        const cx = startX + c * (cell + gap);
        const cy = startY + r * (cell + gap);
        const open = s.opened.has(num);

        ctx.fillStyle = open ? '#f5b824' : '#253158';
        ctx.strokeStyle = open ? '#fff7c2' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(cx, cy, cell, cell, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = open ? '#241400' : '#f4f7ff';
        ctx.font = num === 5 ? '900 11px Orbitron, sans-serif' : '900 22px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(num === 5 ? 'FREE' : String(num), cx + cell / 2, cy + cell / 2);
      }
    }

    ctx.fillStyle = '#e8f0ff';
    ctx.font = '700 11px Noto Sans JP, sans-serif';
    ctx.fillText('0:100 / 1:200 / 2:400 / 3+:JP!', x + 116, y + 256);
  }
}
