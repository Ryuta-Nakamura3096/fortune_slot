// Physical-style lotteries: Station Challenge (4-hole Croon + Pizza Roulette),
// Crimson JPC (4-color 3-ball race), Aqua JPC (Multiplier + 12-hole wheel),
// Fortune JPC (3x3 Bingo with card grade + 8-hole number wheel)

const CX = 340;
const CY = 256;

const COLOR_MAP = {
  crimson: { bg: '#e62e52', stroke: '#ff9bb0', label: 'CRIMSON', icon: '🔥' },
  aqua: { bg: '#13b6f0', stroke: '#a0eeff', label: 'AQUA', icon: '💧' },
  fortune: { bg: '#f2b824', stroke: '#fff2a6', label: 'FORTUNE', icon: '🌟' },
  allup: { bg: '#9b59ff', stroke: '#e2c7ff', label: 'ALL UP', icon: '💎' },
  normal: { bg: '#2f3d68', stroke: '#8ea6e0', label: 'WIN', icon: '🪙' },
};

export function createInitialPizza() {
  return [
    { kind: 'jpc', color: 'crimson', value: 0 },
    { kind: 'win', color: 'normal', value: 50 },
    { kind: 'jpc', color: 'aqua', value: 0 },
    { kind: 'win', color: 'normal', value: 30 },
    { kind: 'jpc', color: 'fortune', value: 0 },
    { kind: 'win', color: 'normal', value: 30 },
  ];
}

export class LotteryController {
  constructor(audio, callbacks) {
    this.audio = audio;
    this.callbacks = callbacks; // { onGetJp, onAwardMedals, onAwardOrb, onJackpotWin, onPizzaChange, onCutin, onPrompt, onLog, onEnd }

    this.pizza = createInitialPizza();
    this.pizzaAngle = 0;

    this.state = null; // null when idle (pusher mode)
    this.wheelAngle = 0;
  }

  isActive() {
    return this.state !== null;
  }

  canLaunchBall() {
    if (!this.state) return false;
    return this.state.phase === 'wait_launch';
  }

  loadPizza(savedPizza) {
    if (Array.isArray(savedPizza) && savedPizza.length === 6) {
      this.pizza = savedPizza;
    }
  }

  growRandomPizzaSlice(preferredColor = null) {
    const winIndices = this.pizza
      .map((s, idx) => (s.kind === 'win' ? idx : -1))
      .filter((i) => i >= 0);
    if (winIndices.length === 0) return false;
    const idx = winIndices[Math.floor(Math.random() * winIndices.length)];
    const colors = ['crimson', 'aqua', 'fortune'];
    const c = preferredColor || colors[Math.floor(Math.random() * colors.length)];
    this.pizza[idx] = { kind: 'jpc', color: c, value: 0, upgraded: true };
    this.callbacks.onPizzaChange?.(this.pizza);
    return true;
  }

  _resetExtraSlicesOfColor(color) {
    // Keep at least the original base slice for each color
    const baseIdx = { crimson: 0, aqua: 2, fortune: 4 }[color];
    for (let i = 0; i < 6; i++) {
      if (i !== baseIdx && this.pizza[i].kind === 'jpc' && this.pizza[i].color === color) {
        this.pizza[i] = { kind: 'win', color: 'normal', value: i === 1 ? 50 : 30 };
      }
    }
    this.callbacks.onPizzaChange?.(this.pizza);
  }

  startStationChallenge() {
    if (this.state) return;
    this.state = {
      type: 'station',
      phase: 'wait_launch',
      selectedColor: null,
      ball: null,
      pizzaSpinSpeed: 0,
      pizzaSpinTimer: 0,
      pockets: [
        { color: 'crimson', label: '🔥 赤' },
        { color: 'aqua', label: '💧 青' },
        { color: 'fortune', label: '🌟 黄' },
        { color: 'allup', label: '💎 +30' },
      ],
      autoWait: 0,
      resolveTimer: 0,
      bannerText: '',
    };
    this.callbacks.onCutin?.('🔮 STATION CHALLENGE!!', 1200);
    this._syncPrompt();
  }

  _enterJackpotChance(color) {
    this._resetExtraSlicesOfColor(color);
    this.audio.playJpcEnter();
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
        ballsFired: 0,
        resolveTimer: 0,
        autoWait: 0,
        reachPulse: 0,
      };
    } else if (color === 'aqua') {
      this.callbacks.onCutin?.('💧 AQUA JP CHANCE!!', 1500);
      this.state = {
        type: 'aqua',
        stage: 'mult', // 'mult' -> 'wheel'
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
        resolveTimer: 0,
        autoWait: 0,
      };
    } else {
      this.callbacks.onCutin?.('🌟 FORTUNE JP CHANCE!!', 1500);
      const gradeRoll = Math.random();
      let grade = 'STANDARD';
      const opened = new Set([5]); // center FREE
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
        pockets: [1, 2, 3, 4, 6, 7, 8, 'WILD'], // 5 is already FREE!
        ball: null,
        resolveTimer: 0,
        autoWait: 0,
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
    const showLaunch = s.phase === 'wait_launch';

    if (s.type === 'station') {
      title = s.phase === 'pizza_spin' ? '🍕 ピザルーレット抽選中...' : '🔮 STATION CHALLENGE';
      sub = showLaunch ? 'Space / ボタン でクルーンへ発射！' : s.bannerText || 'ボール回転中...';
    } else if (s.type === 'crimson') {
      const isReach = s.counts.red === 2;
      title = isReach ? '🔥 CRIMSON JP REACH!!' : '🔥 CRIMSON JP CHANCE';
      sub = showLaunch ? `Space / ボタン でボール投入！（球数: ${s.ballsFired}）` : 'カラーレース抽選中...';
    } else if (s.type === 'aqua') {
      if (s.stage === 'mult') {
        title = '💧 AQUA JPC — 1st 倍率クルーン';
        sub = showLaunch ? 'Space / ボタン で倍率抽選（最大×3）！' : '倍率決定中...';
      } else {
        title = `💧 AQUA JPC — 2nd 大型ホイール (×${s.mult})`;
        sub = showLaunch ? 'Space / ボタン で12穴ホイールへ投入！' : '配当＆JP抽選中...';
      }
    } else if (s.type === 'fortune') {
      title = `🌟 FORTUNE JPC (${s.grade})`;
      sub = showLaunch
        ? `残り ${s.ballsLeft} 球 — Space / ボタン で発射！`
        : s.lastHit || 'ビンゴナンバー抽選中...';
    }

    this.callbacks.onPrompt?.({ title, sub, showLaunch });
  }

  launchBall() {
    if (!this.canLaunchBall()) return false;
    const s = this.state;
    this.audio.playLaunch();
    s.phase = 'ball_spinning';
    s.autoWait = 0;

    let pocketCount = 4;
    if (s.type === 'aqua' && s.stage === 'mult') pocketCount = 6;
    if (s.type === 'aqua' && s.stage === 'wheel') pocketCount = 12;
    if (s.type === 'fortune') pocketCount = 8;

    const targetIndex = Math.floor(Math.random() * pocketCount);
    s.ball = {
      angle: Math.random() * Math.PI * 2,
      speed: 11.5 + Math.random() * 2.5,
      radius: 148,
      targetRadius: 72,
      time: 0,
      duration: s.type === 'crimson' ? 1.55 : 2.1,
      targetIndex,
      pocketCount,
      bounceTick: 0,
    };
    this._syncPrompt();
    return true;
  }

  update(dt, autoPlay = false) {
    this.wheelAngle += dt * (this.state?.type === 'crimson' ? 1.55 : 0.95);
    const s = this.state;
    if (!s) return;

    if (s.type === 'crimson' && s.counts.red === 2) {
      s.reachPulse += dt * 7;
    }

    // Auto-launch if AUTO is on (after short pause so player sees prompt)
    if (s.phase === 'wait_launch' && autoPlay) {
      s.autoWait += dt;
      if (s.autoWait >= 0.85) {
        this.launchBall();
      }
    }

    if (s.phase === 'ball_spinning' && s.ball) {
      const b = s.ball;
      b.time += dt;
      const t = Math.min(1, b.time / b.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      b.angle += b.speed * (1 - easeOut * 0.86) * dt;
      b.radius = 152 - easeOut * (152 - b.targetRadius);

      b.bounceTick += dt;
      if (t > 0.65 && t < 0.96 && b.bounceTick >= 0.14) {
        b.bounceTick = 0;
        this.audio.playBounce();
      }

      if (t >= 1) {
        // Snap ball cleanly into chosen pocket
        const pocketAngle = this.wheelAngle + (b.targetIndex + 0.5) * ((Math.PI * 2) / b.pocketCount);
        b.angle = pocketAngle;
        b.radius = b.targetRadius;
        this._resolveBall(b.targetIndex);
      }
      return;
    }

    if (s.phase === 'pizza_spin') {
      s.pizzaSpinTimer -= dt;
      this.pizzaAngle += s.pizzaSpinSpeed * dt;
      s.pizzaSpinSpeed *= Math.pow(0.28, dt);
      if (s.pizzaSpinTimer <= 0) {
        this._resolvePizza();
      }
      return;
    }

    if (s.phase === 'pause') {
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
      const p = s.pockets[idx];
      if (p.color === 'allup') {
        this.audio.playUpgrade();
        this.callbacks.onAwardMedals?.(30, false);
        this.growRandomPizzaSlice();
        s.bannerText = '💎 ALL UP! +30枚＆ピザ昇格！もう一度抽選！';
        s.phase = 'pause';
        s.resolveTimer = 1.25;
        s.nextAction = () => {
          s.phase = 'wait_launch';
          s.ball = null;
          this._syncPrompt();
        };
        this._syncPrompt();
        return;
      }
      this.audio.playPocket(true);
      s.selectedColor = p.color;
      s.bannerText = `${COLOR_MAP[p.color].icon} ${COLOR_MAP[p.color].label} 入賞！ピザ回転！`;
      s.phase = 'pizza_spin';
      s.pizzaSpinSpeed = 14 + Math.random() * 6;
      s.pizzaSpinTimer = 2.15;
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
        this.audio.playPocket(true);
        this.callbacks.onAwardMedals?.(p.reward, false);
        if (p.orb) this.callbacks.onAwardOrb?.();
        this.callbacks.onCutin?.(`CRIMSON JPC: +${p.reward}${p.orb ? ' + 🔮ORB' : ''}`, 1300);
        this.callbacks.onLog?.(`CRIMSON JPC 終了: ${p.reward} 枚${p.orb ? ' + オーブ' : ''} 獲得`);
        s.phase = 'pause';
        s.resolveTimer = 1.1;
        this._syncPrompt();
        return;
      }

      if (p.key === 'red' && s.counts.red === 2) {
        this.audio.playCrimsonReach();
        this.callbacks.onCutin?.('🔥 CRIMSON JP REACH!!', 1100);
      } else {
        this.audio.playPocket(false);
      }

      s.phase = 'pause';
      s.resolveTimer = 0.65;
      s.nextAction = () => {
        s.phase = 'wait_launch';
        s.ball = null;
        this._syncPrompt();
      };
      this._syncPrompt();
      return;
    }

    if (s.type === 'aqua') {
      if (s.stage === 'mult') {
        s.mult = s.multPockets[idx];
        this.audio.playUpgrade();
        this.callbacks.onCutin?.(`×${s.mult} 倍率確定!!`, 1150);
        s.phase = 'pause';
        s.resolveTimer = 1.05;
        s.nextAction = () => {
          s.stage = 'wheel';
          s.phase = 'wait_launch';
          s.ball = null;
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
      this.audio.playPocket(true);
      this.callbacks.onAwardMedals?.(medals, false);
      if (p.kind === 'orb') this.callbacks.onAwardOrb?.();
      this.callbacks.onCutin?.(`AQUA JPC: +${medals}${p.kind === 'orb' ? ' + 🔮ORB' : ''}`, 1300);
      this.callbacks.onLog?.(`AQUA JPC (×${s.mult}) 終了: +${medals} 枚 獲得`);
      s.phase = 'pause';
      s.resolveTimer = 1.1;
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
        this.audio.playUpgrade();
      } else if (s.opened.has(val)) {
        // Rescue bounce to an adjacent closed cell + 30 bonus!
        this.callbacks.onAwardMedals?.(30, false);
        const closed = [1, 2, 3, 4, 6, 7, 8, 9].filter((n) => !s.opened.has(n));
        if (closed.length > 0) {
          const picked = closed[Math.floor(Math.random() * closed.length)];
          s.opened.add(picked);
          s.lastHit = `[${val}] 重複 +30! 救済で [${picked}] 開放！`;
        } else {
          s.lastHit = `[${val}] 重複 +30 BONUS!`;
        }
        this.audio.playPocket(false);
      } else {
        s.opened.add(val);
        s.lastHit = `マス [${val}] 開放！`;
        this.audio.playPocket(false);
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
        this.audio.playPocket(true);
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
        this._syncPrompt();
      };
      this._syncPrompt();
    }
  }

  _resolvePizza() {
    const s = this.state;
    // Pointer is at top (-PI/2)
    const sliceAngle = (Math.PI * 2) / 6;
    const rel = ((-Math.PI / 2 - this.pizzaAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.floor(rel / sliceAngle) % 6;
    const slice = this.pizza[idx];

    if (slice.kind === 'jpc') {
      this._enterJackpotChance(slice.color);
      return;
    }

    // Normal WIN slice -> award medals AND upgrade this slice into the landed color's JPC slice!
    const winAmt = slice.value || 30;
    this.audio.playUpgrade();
    this.callbacks.onAwardMedals?.(winAmt, false);
    this.pizza[idx] = { kind: 'jpc', color: s.selectedColor, value: 0, upgraded: true };
    this.callbacks.onPizzaChange?.(this.pizza);
    this.callbacks.onCutin?.(`+${winAmt}枚 ＆ ${COLOR_MAP[s.selectedColor].label} JPC 枠追加!`, 1400);
    this.callbacks.onLog?.(`SC結果: +${winAmt}枚 ＆ ピザに ${COLOR_MAP[s.selectedColor].label} JPC 枠が成長！`);

    s.phase = 'pause';
    s.resolveTimer = 1.15;
    this._syncPrompt();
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

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fillStyle = info.bg;
      ctx.fill();
      ctx.strokeStyle = '#fff3be';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Label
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
        ctx.font = '900 13px Orbitron, sans-serif';
        ctx.fillText(String(s.value), r * 0.62, -4);
        ctx.font = '700 8px Orbitron, sans-serif';
        ctx.fillText('WIN', r * 0.62, 9);
      }
      ctx.restore();
    }

    // Center hub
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

    ctx.save();
    // Dim arcade backdrop behind lottery machine
    const bg = ctx.createRadialGradient(CX, CY, 30, CX, CY, 420);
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
      bg.addColorStop(0, 'rgba(34, 44, 108, 0.95)');
      bg.addColorStop(1, 'rgba(8, 12, 30, 0.97)');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 680, 500);

    if (s.type === 'crimson' && s.counts.red === 2) {
      const a = 0.14 + Math.abs(Math.sin(s.reachPulse)) * 0.18;
      ctx.fillStyle = `rgba(255, 32, 72, ${a})`;
      ctx.fillRect(0, 0, 680, 500);
    }

    if (s.type === 'station') {
      this._drawCroonWheel(
        ctx,
        CX,
        CY + 16,
        158,
        s.pockets.map((p) => ({
          label: p.label,
          bg: COLOR_MAP[p.color].bg,
          stroke: COLOR_MAP[p.color].stroke,
        }))
      );
      this._drawBall(ctx, CX, CY + 16, s.ball);
    } else if (s.type === 'crimson') {
      // Shift wheel slightly left, scoreboard on right
      this._drawCroonWheel(
        ctx,
        245,
        CY + 16,
        148,
        s.pockets.map((p) => ({ label: p.label, bg: p.color, stroke: '#fff' }))
      );
      this._drawBall(ctx, 245, CY + 16, s.ball);
      this._drawCrimsonBoard(ctx, 438, 130, s);
    } else if (s.type === 'aqua') {
      if (s.stage === 'mult') {
        this._drawCroonWheel(
          ctx,
          CX,
          CY + 16,
          158,
          s.multPockets.map((m) => ({
            label: `×${m}`,
            bg: m === 3 ? '#ff8f1f' : m === 2 ? '#15b8f0' : '#26386e',
            stroke: m === 3 ? '#fff2a6' : '#a8efff',
          }))
        );
        this._drawBall(ctx, CX, CY + 16, s.ball);
      } else {
        const aquaJp = (this.callbacks.onGetJp?.('aqua') ?? 1200) * s.mult;
        this._drawCroonWheel(
          ctx,
          CX,
          CY + 16,
          166,
          s.wheelPockets.map((p) => ({
            label: p.kind === 'jp' ? `JP\n${aquaJp}` : p.kind === 'orb' ? `${p.val * s.mult}+🔮` : `${p.val * s.mult}`,
            bg: p.color,
            stroke: p.kind === 'jp' ? '#fff7b0' : '#bceeff',
          })),
          true
        );
        this._drawBall(ctx, CX, CY + 16, s.ball);
      }
    } else if (s.type === 'fortune') {
      this._drawCroonWheel(
        ctx,
        235,
        CY + 18,
        142,
        s.pockets.map((v) => ({
          label: v === 'WILD' ? '★' : String(v),
          bg: v === 'WILD' ? '#c83eff' : s.opened.has(v) ? '#2f3e60' : '#d99a12',
          stroke: '#fff3ba',
        }))
      );
      this._drawBall(ctx, 235, CY + 18, s.ball);
      this._drawBingoCard(ctx, 418, 128, s);
    }

    ctx.restore();
  }

  _drawCroonWheel(ctx, cx, cy, outerR, slices, compactText = false) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer neon bezel
    ctx.beginPath();
    ctx.arc(0, 0, outerR + 14, 0, Math.PI * 2);
    ctx.fillStyle = '#0e1430';
    ctx.fill();
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.rotate(this.wheelAngle);
    const n = slices.length;
    const step = (Math.PI * 2) / n;

    for (let i = 0; i < n; i++) {
      const a0 = i * step;
      const a1 = a0 + step;
      const sl = slices[i];

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, outerR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = sl.bg;
      ctx.fill();
      ctx.strokeStyle = sl.stroke || '#fff';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Pocket hole indicator
      const px = Math.cos(a0 + step / 2) * (outerR * 0.48);
      const py = Math.sin(a0 + step / 2) * (outerR * 0.48);
      ctx.beginPath();
      ctx.arc(px, py, compactText ? 11 : 18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Label
      ctx.save();
      ctx.rotate(a0 + step / 2);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = compactText ? '900 11px Orbitron, sans-serif' : '900 16px Orbitron, Noto Sans JP, sans-serif';
      const lines = sl.label.split('\n');
      if (lines.length === 1) {
        ctx.fillText(lines[0], outerR * 0.78, 0);
      } else {
        ctx.fillText(lines[0], outerR * 0.78, -7);
        ctx.fillText(lines[1], outerR * 0.78, 7);
      }
      ctx.restore();
    }

    // Center crown hub
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fillStyle = '#141a38';
    ctx.fill();
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff2a6';
    ctx.font = '900 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♛', 0, 1);

    ctx.restore();
  }

  _drawBall(ctx, cx, cy, ball) {
    if (!ball) return;
    const x = cx + Math.cos(ball.angle) * ball.radius;
    const y = cy + Math.sin(ball.angle) * ball.radius;
    ctx.save();
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 16;
    const g = ctx.createRadialGradient(x - 4, y - 4, 2, x, y, 12);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.6, '#d9e6ff');
    g.addColorStop(1, '#5878a8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawCrimsonBoard(ctx, x, y, s) {
    const jpVal = this.callbacks.onGetJp?.('crimson') ?? 1000;
    ctx.fillStyle = 'rgba(10, 10, 24, 0.85)';
    ctx.strokeStyle = 'rgba(255, 130, 155, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, 214, 260, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff9bb0';
    ctx.font = '900 12px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('3球先取で獲得!!', x + 107, y + 26);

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
        ctx.arc(x + 132 + k * 24, ry - 4, 9, 0, Math.PI * 2);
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
    ctx.roundRect(x, y, 224, 276, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffe680';
    ctx.font = '900 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${s.grade} / ${lines} LINE`, x + 112, y + 24);

    const cell = 58;
    const gap = 8;
    const startX = x + 17;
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
    ctx.fillText('0:100 / 1:200 / 2:400 / 3+:JP!', x + 112, y + 256);
  }
}
