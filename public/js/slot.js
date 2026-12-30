// 3-Reel digital slot engine with stock holds, Stock LV, modes, reach/super reach, upgrade, and freeze

export const SYMBOLS = [
  { id: '2', label: '2', sub: 'WIN', cls: 'sym-even', kind: 'even' },
  { id: '4', label: '4', sub: 'WIN', cls: 'sym-even', kind: 'even' },
  { id: '6', label: '6', sub: 'WIN', cls: 'sym-even', kind: 'even' },
  { id: '1', label: '1', sub: 'SUPER', cls: 'sym-odd', kind: 'odd' },
  { id: '3', label: '3', sub: 'SUPER', cls: 'sym-odd', kind: 'odd' },
  { id: '5', label: '5', sub: 'SUPER', cls: 'sym-odd', kind: 'odd' },
  { id: 'ORB', label: '🔮', sub: 'ORB', cls: 'sym-orb', kind: 'orb' },
  { id: 'CRYSTAL', label: '💎', sub: 'CRYSTAL', cls: 'sym-crystal', kind: 'crystal' },
  { id: 'DIRECT', label: '🎯', sub: 'DIRECT', cls: 'sym-direct', kind: 'direct' },
  { id: '7', label: '7', sub: 'LEGEND', cls: 'sym-seven', kind: 'seven' },
];

const SYMBOL_MAP = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));
const CELL_H = 52;
const STOCK_MAX = 8;
const LEVEL_MULTIPLIERS = [1.0, 1.5, 2.0, 2.5, 3.0];

function pickWeighted(items) {
  const total = items.reduce((acc, it) => acc + it.w, 0);
  let r = Math.random() * total;
  for (const it of items) {
    r -= it.w;
    if (r <= 0) return it.v;
  }
  return items[items.length - 1].v;
}

function buildCellHtml(sym) {
  return `<div class="reel-cell"><span class="reel-sym ${sym.cls}">${sym.label}</span><span class="reel-sym-sub ${sym.cls}">${sym.sub}</span></div>`;
}

export class SlotMachine {
  constructor(dom, audio, callbacks) {
    this.dom = dom;
    this.audio = audio;
    this.callbacks = callbacks; // { onWin, onBanner, onLog, canSpin }

    this.mode = 'normal'; // 'normal' | 'super' | 'legend'
    this.legendRemaining = 0;
    this.stocks = []; // array of color tiers: 'blue'|'green'|'red'|'rainbow'
    this.stockLevel = 1; // 1..5
    this.levelProgress = 0;

    this.spinning = false;
    this.spinTimer = 0;
    this.spinPlan = null;
    this.currentReels = ['7', '7', '7'];
    this.reelStopped = [true, true, true];
    this.reelPositions = [0, 0, 0];
    this.reelSpeeds = [0, 0, 0];
    this.tickAccum = 0;
    this.pendingPause = 0;

    this.stripData = [[], [], []];
    this._initReels();
    this.renderStatus();
  }

  _initReels() {
    for (let i = 0; i < 3; i++) {
      const stripEl = this.dom.reelStrips[i];
      const baseIds = ['7', '2', 'ORB', '3', 'CRYSTAL', '4', '1', 'DIRECT', '6', '5'];
      const fullIds = [...baseIds, ...baseIds, ...baseIds];
      this.stripData[i] = fullIds;
      stripEl.innerHTML = fullIds.map((id) => buildCellHtml(SYMBOL_MAP[id])).join('');
      this.reelPositions[i] = 0;
      this._applyReelTransform(i, '7');
    }
  }

  _applyReelTransform(reelIndex, symbolId, offsetPx = 0) {
    const stripEl = this.dom.reelStrips[reelIndex];
    const data = this.stripData[reelIndex];
    const idx = data.indexOf(symbolId, 10);
    const centerIdx = idx >= 0 ? idx : 10;
    // Middle visible cell is y = CELL_H (window height = 3 * CELL_H = 156)
    const translateY = -(centerIdx * CELL_H - CELL_H) + offsetPx;
    stripEl.style.transform = `translateY(${translateY}px)`;
  }

  _applyScrollingOffset(reelIndex, px) {
    const stripEl = this.dom.reelStrips[reelIndex];
    const loopLen = 10 * CELL_H;
    const mod = ((px % loopLen) + loopLen) % loopLen;
    stripEl.style.transform = `translateY(${-mod}px)`;
  }

  getStockMultiplier() {
    return LEVEL_MULTIPLIERS[Math.max(0, Math.min(4, this.stockLevel - 1))];
  }

  addStock(fromChecker = true) {
    const roll = Math.random();
    let tier = 'blue';
    if (this.mode === 'legend' || roll < 0.06) tier = 'rainbow';
    else if (roll < 0.24) tier = 'red';
    else if (roll < 0.56) tier = 'green';

    if (this.stocks.length < STOCK_MAX) {
      this.stocks.push(tier);
    } else if (fromChecker) {
      // Stock is full -> advance Stock Level up to LV.5
      this.levelProgress += 1;
      if (this.stockLevel < 5 && this.levelProgress >= 2) {
        this.stockLevel += 1;
        this.levelProgress = 0;
        this.audio.playUpgrade();
        this.callbacks.onLog?.(`保留満タン！STOCK LV.${this.stockLevel} (×${this.getStockMultiplier().toFixed(1)}) に昇格！`);
      } else {
        // Upgrade a blue stock if any
        const idx = this.stocks.indexOf('blue');
        if (idx >= 0) this.stocks[idx] = 'red';
      }
    }
    this.renderStatus();
  }

  renderStatus() {
    // Mode badge
    const mb = this.dom.modeBadge;
    mb.className = 'mode-badge';
    if (this.mode === 'legend') {
      mb.classList.add('mode-legend');
      mb.textContent = '👑 LEGEND MODE';
      this.dom.legendInfo.textContent = '継続率80%!';
    } else if (this.mode === 'super') {
      mb.classList.add('mode-super');
      mb.textContent = '🔥 SUPER MODE (確変)';
      this.dom.legendInfo.textContent = '当選UP!';
    } else {
      mb.classList.add('mode-normal');
      mb.textContent = 'NORMAL MODE';
      this.dom.legendInfo.textContent = '';
    }

    this.dom.stockLevelText.textContent = `LV.${this.stockLevel} (×${this.getStockMultiplier().toFixed(1)})`;

    // Stock dots
    const dots = this.dom.stockSlots.querySelectorAll('.stock-dot');
    dots.forEach((dot, i) => {
      dot.className = 'stock-dot';
      if (i < this.stocks.length) {
        dot.classList.add(`filled-${this.stocks[i]}`);
      }
    });
  }

  _rollOutcome(stockTier) {
    const isFreeze = Math.random() < (stockTier === 'rainbow' ? 0.16 : 0.015);
    if (isFreeze) {
      return {
        win: true,
        symbol: Math.random() < 0.58 ? '7' : 'DIRECT',
        preview: 'rainbow',
        isReach: true,
        isSuperReach: true,
        isFreeze: true,
        isUpgrade: false,
      };
    }

    let winChance = 0.34;
    if (this.mode === 'super') winChance = 0.54;
    if (this.mode === 'legend') winChance = 0.88;
    if (stockTier === 'green') winChance += 0.08;
    if (stockTier === 'red') winChance += 0.22;
    if (stockTier === 'rainbow') winChance = 1.0;

    const isWin = Math.random() < Math.min(0.98, winChance);
    let symbol = null;
    let isReach = false;
    let isSuperReach = false;
    let isUpgrade = false;
    let preview = 'none';

    if (isWin) {
      if (this.mode === 'legend') {
        symbol = pickWeighted([
          { v: '1', w: 24 },
          { v: '3', w: 24 },
          { v: '5', w: 20 },
          { v: 'ORB', w: 18 },
          { v: 'CRYSTAL', w: 14 },
          { v: 'DIRECT', w: 12 },
          { v: '7', w: 6 },
        ]);
      } else if (this.mode === 'super') {
        symbol = pickWeighted([
          { v: '2', w: 18 },
          { v: '4', w: 18 },
          { v: '6', w: 16 },
          { v: '1', w: 20 },
          { v: '3', w: 20 },
          { v: '5', w: 18 },
          { v: 'ORB', w: 18 },
          { v: 'CRYSTAL', w: 12 },
          { v: 'DIRECT', w: 9 },
          { v: '7', w: 4 },
        ]);
      } else {
        symbol = pickWeighted([
          { v: '2', w: 26 },
          { v: '4', w: 24 },
          { v: '6', w: 22 },
          { v: '1', w: 14 },
          { v: '3', w: 14 },
          { v: '5', w: 12 },
          { v: 'ORB', w: 15 },
          { v: 'CRYSTAL', w: 9 },
          { v: 'DIRECT', w: 7 },
          { v: '7', w: 2.5 },
        ]);
      }

      isReach = symbol === '7' || symbol === 'DIRECT' || symbol === 'ORB' || symbol === 'CRYSTAL' || Math.random() < 0.45;
      isSuperReach = isReach && (symbol === '7' || symbol === 'DIRECT' || Math.random() < 0.36);

      // Even -> upgrade chance!
      if ((symbol === '2' || symbol === '4' || symbol === '6') && Math.random() < 0.24) {
        isUpgrade = true;
      }

      if (symbol === '7' || symbol === 'DIRECT' || stockTier === 'rainbow') {
        preview = 'rainbow';
      } else if (isSuperReach || symbol === 'ORB' || symbol === 'CRYSTAL' || symbol === '1' || symbol === '3' || symbol === '5') {
        preview = Math.random() < 0.72 ? 'red' : 'blue';
      } else if (Math.random() < 0.5) {
        preview = 'blue';
      }
    } else {
      // Tease / miss
      isReach = Math.random() < 0.22;
      isSuperReach = isReach && Math.random() < 0.22;
      if (isSuperReach) preview = 'red';
      else if (isReach || stockTier === 'red') preview = 'blue';
    }

    return {
      win: isWin,
      symbol,
      preview,
      isReach,
      isSuperReach,
      isFreeze: false,
      isUpgrade,
    };
  }

  _startSpin() {
    if (this.stocks.length === 0) return;
    const stockTier = this.stocks.shift();
    this.renderStatus();

    const outcome = this._rollOutcome(stockTier);
    let targets;
    if (outcome.win) {
      targets = [outcome.symbol, outcome.symbol, outcome.symbol];
    } else if (outcome.isReach) {
      const teasePool = ['1', '3', '5', '7', 'ORB', 'DIRECT', '2', '4', '6'];
      const pairSym = teasePool[Math.floor(Math.random() * teasePool.length)];
      const others = SYMBOLS.map((s) => s.id).filter((id) => id !== pairSym);
      targets = [pairSym, pairSym, others[Math.floor(Math.random() * others.length)]];
    } else {
      const pool = SYMBOLS.map((s) => s.id);
      const a = pool[Math.floor(Math.random() * pool.length)];
      const b = pool[Math.floor(Math.random() * pool.length)];
      let c = pool[Math.floor(Math.random() * pool.length)];
      if (a === b && b === c) c = pool[(pool.indexOf(c) + 1) % pool.length];
      targets = [a, b, c];
    }

    this.spinning = true;
    this.spinTimer = 0;
    this.reelStopped = [false, false, false];
    this.reelSpeeds = [1150, 1280, 1400];

    const freezeOffset = outcome.isFreeze ? 1.15 : 0;
    const stopTimes = [
      freezeOffset + 0.52,
      freezeOffset + 0.88,
      freezeOffset + (outcome.isSuperReach ? 1.95 : outcome.isReach ? 1.52 : 1.16),
    ];

    this.spinPlan = {
      ...outcome,
      targets,
      stopTimes,
      reachTriggered: false,
      freezeEnded: !outcome.isFreeze,
      upgradeTriggered: false,
      upgradeDone: !outcome.isUpgrade,
    };

    // Visual preview flash
    this._clearVisualEffects();
    if (outcome.preview === 'blue') this.dom.slotFrame.classList.add('preview-blue');
    if (outcome.preview === 'red') this.dom.slotFrame.classList.add('preview-red');
    if (outcome.preview === 'rainbow') this.dom.slotFrame.classList.add('preview-rainbow');

    if (outcome.isFreeze) {
      this.dom.slotFreezeOverlay.classList.remove('hidden');
      this.dom.slotBanner.textContent = '…!!';
      this.audio.playFreeze();
    } else if (outcome.preview === 'rainbow') {
      this.dom.slotBanner.textContent = '🌈 大チャンス!!';
    } else if (outcome.preview === 'red') {
      this.dom.slotBanner.textContent = '🔥 激アツ発光予告!!';
    } else {
      this.dom.slotBanner.textContent = 'SPINNING...';
    }
  }

  _clearVisualEffects() {
    this.dom.slotFrame.classList.remove('preview-blue', 'preview-red', 'preview-rainbow');
    this.dom.reachLaser.classList.add('hidden');
    this.dom.slotFreezeOverlay.classList.add('hidden');
  }

  update(dt) {
    if (this.pendingPause > 0) {
      this.pendingPause -= dt;
      return;
    }

    if (!this.spinning) {
      if (this.stocks.length > 0 && (!this.callbacks.canSpin || this.callbacks.canSpin())) {
        this._startSpin();
      }
      return;
    }

    const plan = this.spinPlan;
    this.spinTimer += dt;

    if (!plan.freezeEnded && this.spinTimer >= 1.05) {
      plan.freezeEnded = true;
      this.dom.slotFreezeOverlay.classList.add('hidden');
      this.dom.slotBanner.textContent = '👑 TRINITY 全回転チャンス!!';
    }

    // Reel ticking audio
    this.tickAccum += dt;
    if (plan.freezeEnded && this.tickAccum >= 0.085 && this.reelStopped.some((s) => !s)) {
      this.tickAccum = 0;
      this.audio.playReelTick();
    }

    for (let i = 0; i < 3; i++) {
      if (this.reelStopped[i]) continue;
      this.reelPositions[i] += this.reelSpeeds[i] * dt;
      this._applyScrollingOffset(i, this.reelPositions[i]);

      if (this.spinTimer >= plan.stopTimes[i]) {
        this.reelStopped[i] = true;
        this.currentReels[i] = plan.targets[i];
        this._applyReelTransform(i, plan.targets[i]);
        this.audio.playReelStop(i);

        // Bounce visual cue
        const stripEl = this.dom.reelStrips[i];
        stripEl.animate(
          [
            { transform: `${stripEl.style.transform} translateY(10px)` },
            { transform: `${stripEl.style.transform} translateY(-4px)` },
            { transform: stripEl.style.transform },
          ],
          { duration: 180, easing: 'ease-out' }
        );

        // Reach check right after reel 2 (index 1) stops
        if (i === 1 && plan.targets[0] === plan.targets[1] && !plan.reachTriggered) {
          plan.reachTriggered = true;
          this.audio.playReach(plan.isSuperReach);
          if (plan.isSuperReach) {
            this.dom.reachLaser.classList.remove('hidden');
            this.dom.slotBanner.textContent = '⚡ TRINITY SUPER REACH!!';
          } else {
            this.dom.slotBanner.textContent = 'REACH!!';
          }
        }
      }
    }

    if (this.reelStopped.every(Boolean)) {
      if (!plan.upgradeDone) {
        if (!plan.upgradeTriggered) {
          plan.upgradeTriggered = true;
          plan.upgradeFinishAt = this.spinTimer + 0.65;
          this.dom.slotBanner.textContent = '⚡ UPGRADE CHANCE!!';
          this.audio.playUpgrade();
          return;
        }
        if (this.spinTimer < plan.upgradeFinishAt) return;
        plan.upgradeDone = true;
        const upgraded = Math.random() < 0.14 ? '7' : ['1', '3', '5'][Math.floor(Math.random() * 3)];
        plan.symbol = upgraded;
        this.currentReels = [upgraded, upgraded, upgraded];
        for (let i = 0; i < 3; i++) this._applyReelTransform(i, upgraded);
      }

      this._finishSpin(plan);
    }
  }

  _finishSpin(plan) {
    this.spinning = false;
    this._clearVisualEffects();

    if (!plan.win) {
      this.dom.slotBanner.textContent =
        this.stocks.length > 0 ? 'NEXT SPIN...' : 'START CHECKER にメダルを入れよう！';
      this.pendingPause = 0.25;
      return;
    }

    const sym = plan.symbol;
    const mult = this.getStockMultiplier();

    if (sym === '2' || sym === '4' || sym === '6') {
      const medals = Math.round(15 * mult);
      if (this.mode === 'legend') {
        if (Math.random() < 0.2) {
          this.mode = 'normal';
          this.legendRemaining = 0;
        }
      } else if (this.mode === 'super') {
        this.mode = 'normal';
      }
      this.audio.playSlotWin('even');
      this.dom.slotBanner.textContent = `${sym}${sym}${sym} WIN! +${medals} 枚`;
      this.callbacks.onWin?.({ type: 'even', symbol: sym, medals });
      if (this.stockLevel > 1) {
        this.stockLevel = Math.max(1, this.stockLevel - 1);
      }
    } else if (sym === '1' || sym === '3' || sym === '5') {
      const medals = Math.round(20 * mult);
      if (this.mode !== 'legend') this.mode = 'super';
      this.audio.playSlotWin('odd');
      this.dom.slotBanner.textContent = `🔥 ${sym}${sym}${sym} SUPER! +${medals} 枚`;
      this.callbacks.onWin?.({ type: 'odd', symbol: sym, medals });
    } else if (sym === 'ORB') {
      this.audio.playSlotWin('orb');
      this.dom.slotBanner.textContent = '🔮 ORB WIN! オーブ払い出し！';
      this.callbacks.onWin?.({ type: 'orb', symbol: sym, medals: 10 });
    } else if (sym === 'CRYSTAL') {
      const crystals = Math.random() < 0.45 ? 3 : 2;
      this.audio.playSlotWin('crystal');
      this.dom.slotBanner.textContent = '💎 CRYSTAL WIN! ピザ育成！';
      this.callbacks.onWin?.({ type: 'crystal', symbol: sym, crystals });
    } else if (sym === 'DIRECT') {
      this.audio.playSlotWin('direct');
      this.dom.slotBanner.textContent = '🎯 DIRECT!! STATION CHALLENGE 突入！';
      this.callbacks.onWin?.({ type: 'direct', symbol: sym });
    } else if (sym === '7') {
      this.mode = 'legend';
      this.legendRemaining = 1;
      this.audio.playSlotWin('legend');
      this.dom.slotBanner.textContent = '👑 777 LEGEND MODE 突入!! +100枚';
      this.callbacks.onWin?.({ type: 'legend', symbol: sym, medals: 100 });
    }

    // Legend continuation decay check on non-7 wins
    if (this.mode === 'legend' && sym !== '7' && Math.random() < 0.16) {
      this.mode = 'super';
      this.callbacks.onLog?.('LEGEND MODE 終了 → SUPER MODE 継続');
    }

    this.renderStatus();
    this.pendingPause = 0.65;
  }
}
