// 3-Reel digital slot engine (balanced arcade odds + Left->Right->Center dramatic pacing!)
// - Balanced odds: NORMAL ~16%, SUPER ~28%, LEGEND ~62% (3-6 chain feel)
// - Boosted payouts so every win feels rewarding
// - Smooth real-strip scrolling, Reach slow-crawl tick-by-tick, Near-Miss pauses,
//   2.0-2.5s Win Celebration holds, Upgrade Chance re-spin, and rare Freeze!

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

const REEL_ORDER = ['7', '2', 'ORB', '3', 'CRYSTAL', '4', '1', 'DIRECT', '6', '5'];
const REEL_INDEX = Object.fromEntries(REEL_ORDER.map((id, idx) => [id, idx]));
const SYMBOL_MAP = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));
const CELL_H = 52;
const LOOP_LEN = REEL_ORDER.length * CELL_H;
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

function symbolToTranslateY(symbolId) {
  const baseIdx = REEL_INDEX[symbolId] ?? 0;
  // Center copy starts at index 10; middle visible row is offset by -CELL_H
  const centerIdx = 10 + baseIdx;
  return -(centerIdx * CELL_H - CELL_H);
}

export class SlotMachine {
  constructor(dom, audio, callbacks) {
    this.dom = dom;
    this.audio = audio;
    this.callbacks = callbacks;

    this.mode = 'normal'; // 'normal' | 'super' | 'legend'
    this.stocks = [];
    this.stockLevel = 1;
    this.levelProgress = 0;

    this.spinning = false;
    this.spinTimer = 0;
    this.spinPlan = null;
    this.currentReels = ['7', '7', '7'];
    this.reelStopped = [true, true, true];
    this.reelPositions = [0, 0, 0];
    this.reelSpeeds = [0, 0, 0];
    this.tickAccum = 0;
    this.lastCrawlCell = -1;
    this.pendingPause = 0;
    this.badgeTimer = 0;

    this._initReels();
    this.renderStatus();
  }

  _initReels() {
    const fullIds = [...REEL_ORDER, ...REEL_ORDER, ...REEL_ORDER];
    for (let i = 0; i < 3; i++) {
      const stripEl = this.dom.reelStrips[i];
      stripEl.innerHTML = fullIds.map((id) => buildCellHtml(SYMBOL_MAP[id])).join('');
      this.reelPositions[i] = Math.abs(symbolToTranslateY('7'));
      stripEl.style.transform = `translateY(${symbolToTranslateY('7')}px)`;
    }
  }

  _applyReelSymbol(reelIndex, symbolId) {
    const y = symbolToTranslateY(symbolId);
    this.dom.reelStrips[reelIndex].style.transform = `translateY(${y}px)`;
    this.reelPositions[reelIndex] = Math.abs(y);
  }

  _applyScrollingY(reelIndex, scrollPx) {
    // Keep translateY cleanly inside the middle loop copy [-19*CELL_H, -9*CELL_H]
    const mod = ((scrollPx % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    const y = -(9 * CELL_H + mod);
    this.dom.reelStrips[reelIndex].style.transform = `translateY(${y}px)`;
  }

  _setReelColClasses(states) {
    if (!this.dom.reelCols) return;
    for (let i = 0; i < 3; i++) {
      const el = this.dom.reelCols[i];
      if (!el) continue;
      el.classList.remove('reach-hold', 'reach-spotlight', 'win-celebrate');
      if (states[i]) el.classList.add(states[i]);
    }
  }

  _showBadge(text, variant = '', holdSec = 0) {
    const el = this.dom.slotCutinBadge;
    if (!el) return;
    el.className = 'slot-cutin-badge';
    if (variant) el.classList.add(variant);
    el.textContent = text;
    el.classList.remove('hidden');
    this.badgeTimer = holdSec;
  }

  _hideBadge() {
    const el = this.dom.slotCutinBadge;
    if (el) el.classList.add('hidden');
    this.badgeTimer = 0;
  }

  getStockMultiplier() {
    return LEVEL_MULTIPLIERS[Math.max(0, Math.min(4, this.stockLevel - 1))];
  }

  addStock(fromChecker = true) {
    const roll = Math.random();
    let tier = 'blue';
    if (roll < 0.01) tier = 'rainbow';
    else if (roll < 0.08) tier = 'red';
    else if (roll < 0.27) tier = 'green';

    if (this.stocks.length < STOCK_MAX) {
      this.stocks.push(tier);
    } else if (fromChecker) {
      this.levelProgress += 1;
      if (this.stockLevel < 5 && this.levelProgress >= 2) {
        this.stockLevel += 1;
        this.levelProgress = 0;
        this.audio.playUpgrade?.();
        this.callbacks.onLog?.(`保留満タン！STOCK LV.${this.stockLevel} (×${this.getStockMultiplier().toFixed(1)}) に昇格！`);
      } else {
        const idx = this.stocks.indexOf('blue');
        if (idx >= 0) this.stocks[idx] = 'green';
      }
    }
    this.renderStatus();
  }

  renderStatus() {
    const mb = this.dom.modeBadge;
    mb.className = 'mode-badge';
    if (this.mode === 'legend') {
      mb.classList.add('mode-legend');
      mb.textContent = '👑 LEGEND MODE';
      this.dom.legendInfo.textContent = '継続ラッシュ中!';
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

    const dots = this.dom.stockSlots.querySelectorAll('.stock-dot');
    dots.forEach((dot, i) => {
      dot.className = 'stock-dot';
      if (i < this.stocks.length) {
        dot.classList.add(`filled-${this.stocks[i]}`);
      }
    });
  }

  _rollOutcome(stockTier = 'blue') {
    const isFreeze = Math.random() < (stockTier === 'rainbow' ? 0.12 : 0.004);
    if (isFreeze) {
      return {
        win: true,
        symbol: Math.random() < 0.6 ? '7' : 'DIRECT',
        preview: 'rainbow',
        isReach: true,
        isSuperReach: true,
        isFreeze: true,
        isUpgrade: false,
      };
    }

    let winChance;
    if (this.mode === 'legend') {
      winChance = stockTier === 'rainbow' ? 1.0 : 0.62;
    } else if (this.mode === 'super') {
      winChance = { blue: 0.22, green: 0.34, red: 0.62, rainbow: 1.0 }[stockTier] ?? 0.22;
    } else {
      winChance = { blue: 0.11, green: 0.20, red: 0.48, rainbow: 1.0 }[stockTier] ?? 0.11;
    }

    const isWin = Math.random() < winChance;
    let symbol = null;
    let isReach = false;
    let isSuperReach = false;
    let isUpgrade = false;
    let preview = 'none';

    if (isWin) {
      if (this.mode === 'legend') {
        symbol = pickWeighted([
          { v: '2', w: 12 },
          { v: '4', w: 12 },
          { v: '1', w: 20 },
          { v: '3', w: 20 },
          { v: '5', w: 18 },
          { v: 'ORB', w: 16 },
          { v: 'CRYSTAL', w: 14 },
          { v: 'DIRECT', w: 10 },
          { v: '7', w: 4 },
        ]);
      } else if (this.mode === 'super') {
        symbol = pickWeighted([
          { v: '2', w: 20 },
          { v: '4', w: 20 },
          { v: '6', w: 18 },
          { v: '1', w: 18 },
          { v: '3', w: 18 },
          { v: '5', w: 16 },
          { v: 'ORB', w: 16 },
          { v: 'CRYSTAL', w: 11 },
          { v: 'DIRECT', w: 7 },
          { v: '7', w: 2.5 },
        ]);
      } else {
        symbol = pickWeighted([
          { v: '2', w: 26 },
          { v: '4', w: 24 },
          { v: '6', w: 22 },
          { v: '1', w: 14 },
          { v: '3', w: 14 },
          { v: '5', w: 12 },
          { v: 'ORB', w: 14 },
          { v: 'CRYSTAL', w: 9 },
          { v: 'DIRECT', w: 6 },
          { v: '7', w: 2 },
        ]);
      }

      isReach = true; // Every win feels earned with L->R tenpai!
      isSuperReach =
        symbol === '7' ||
        symbol === 'DIRECT' ||
        symbol === 'ORB' ||
        (Math.random() < 0.32 && (symbol === '1' || symbol === '3' || symbol === '5' || symbol === 'CRYSTAL'));

      if ((symbol === '2' || symbol === '4' || symbol === '6') && Math.random() < 0.22) {
        isUpgrade = true;
      }

      if (symbol === '7' || symbol === 'DIRECT' || stockTier === 'rainbow') {
        preview = 'rainbow';
      } else if (isSuperReach || stockTier === 'red') {
        preview = 'red';
      } else if (Math.random() < 0.55) {
        preview = 'blue';
      }
    } else {
      // Tease / near-miss frequency so players stay engaged without false spam
      isReach = Math.random() < (stockTier === 'red' ? 0.65 : stockTier === 'green' ? 0.38 : 0.24);
      isSuperReach = isReach && Math.random() < (stockTier === 'red' ? 0.45 : 0.22);
      if (isSuperReach) preview = 'red';
      else if (isReach || stockTier === 'green') preview = 'blue';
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
    let crawlStartIdx = 0;
    let crawlEndIdx = 0;
    let crawlCells = 0;

    if (outcome.win) {
      targets = [outcome.symbol, outcome.symbol, outcome.symbol];
    } else if (outcome.isReach) {
      const teasePool = ['1', '3', '5', '7', 'ORB', 'DIRECT', '2', '4', '6', 'CRYSTAL'];
      const pairSym = teasePool[Math.floor(Math.random() * teasePool.length)];
      const pairIdx = REEL_INDEX[pairSym];
      // Land dramatically 1 symbol before or after the winning symbol!
      const offset = Math.random() < 0.5 ? -1 : 1;
      const missSym = REEL_ORDER[(pairIdx + offset + REEL_ORDER.length) % REEL_ORDER.length];
      targets = [pairSym, missSym, pairSym]; // Left(0) === Right(2), Center(1) misses by 1!
    } else {
      const pool = REEL_ORDER;
      const a = pool[Math.floor(Math.random() * pool.length)];
      const b = pool[Math.floor(Math.random() * pool.length)];
      let c = pool[Math.floor(Math.random() * pool.length)];
      if (a === c) c = pool[(pool.indexOf(c) + 1) % pool.length];
      targets = [a, b, c];
    }

    // Center reel (index 1) slow-crawl distance during reach
    if (outcome.isReach) {
      const centerTargetIdx = REEL_INDEX[targets[1]];
      crawlCells = outcome.isSuperReach ? 9 : 6;
      crawlStartIdx = (centerTargetIdx - crawlCells + REEL_ORDER.length * 4) % REEL_ORDER.length;
      crawlEndIdx = crawlStartIdx + crawlCells;
    }

    this.spinning = true;
    this.spinTimer = 0;
    this.reelStopped = [false, false, false];
    this.reelSpeeds = [1080, 1200, 1140];
    this.lastCrawlCell = -1;

    const freezeOffset = outcome.isFreeze ? 1.25 : 0;
    this.spinPlan = {
      ...outcome,
      targets,
      leftStopAt: freezeOffset + 0.90,
      rightStopAt: freezeOffset + 1.45,
      reachHoldEnd: freezeOffset + 1.45 + (outcome.isSuperReach ? 0.45 : 0.35),
      centerStopAt: freezeOffset + (outcome.isReach ? 1.45 + (outcome.isSuperReach ? 0.45 + 2.70 : 0.35 + 1.65) : 2.00),
      crawlStartIdx,
      crawlEndIdx,
      crawlCells,
      reachTriggered: false,
      crawlStarted: false,
      freezeEnded: !outcome.isFreeze,
      celebrationStarted: false,
      celebrationEndAt: 0,
      upgradePhase: outcome.isUpgrade ? 'wait' : 'none', // 'wait' -> 'show_even' -> 'respin' -> 'done'
      upgradeTimer: 0,
    };

    this._clearVisualEffects();
    if (outcome.preview === 'blue') this.dom.slotFrame.classList.add('preview-blue');
    if (outcome.preview === 'red') this.dom.slotFrame.classList.add('preview-red');
    if (outcome.preview === 'rainbow') this.dom.slotFrame.classList.add('preview-rainbow');

    if (outcome.isFreeze) {
      this.dom.slotFreezeOverlay.classList.remove('hidden');
      this.dom.slotBanner.textContent = '…!!';
      this.audio.playFreeze?.();
    } else if (outcome.preview === 'rainbow') {
      this.dom.slotBanner.textContent = '🌈 大チャンス!!';
      this._showBadge('🌈 RAINBOW', 'super', 0.9);
    } else if (outcome.preview === 'red') {
      this.dom.slotBanner.textContent = '🔥 激アツ発光予告!!';
      this._showBadge('🔥 激アツ!!', '', 0.85);
    } else {
      this.dom.slotBanner.textContent = 'SPINNING...';
    }
  }

  _clearVisualEffects() {
    this.dom.slotFrame.classList.remove('preview-blue', 'preview-red', 'preview-rainbow');
    this.dom.reachLaser.classList.add('hidden');
    this.dom.slotFreezeOverlay.classList.add('hidden');
    this._setReelColClasses([null, null, null]);
    this._hideBadge();
  }

  _stopReel(i, symbolId) {
    this.reelStopped[i] = true;
    this.currentReels[i] = symbolId;
    this._applyReelSymbol(i, symbolId);
    this.audio.playReelStop?.(i);

    const stripEl = this.dom.reelStrips[i];
    if (stripEl && typeof stripEl.animate === 'function') {
      stripEl.animate(
        [
          { transform: `${stripEl.style.transform} translateY(11px)` },
          { transform: `${stripEl.style.transform} translateY(-4px)` },
          { transform: stripEl.style.transform },
        ],
        { duration: 200, easing: 'ease-out' }
      );
    }
  }

  update(dt) {
    if (this.badgeTimer > 0) {
      this.badgeTimer -= dt;
      if (this.badgeTimer <= 0 && !this.spinPlan?.celebrationStarted) {
        this._hideBadge();
      }
    }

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

    if (!plan.freezeEnded && this.spinTimer >= 1.15) {
      plan.freezeEnded = true;
      this.dom.slotFreezeOverlay.classList.add('hidden');
      this.dom.slotBanner.textContent = '👑 TRINITY 全回転チャンス!!';
      this._showBadge('👑 全回転', 'super', 1.4);
    }

    // Standard reel spinning sound before reach crawl
    this.tickAccum += dt;
    if (plan.freezeEnded && !plan.crawlStarted && this.tickAccum >= 0.095 && this.reelStopped.some((s) => !s)) {
      this.tickAccum = 0;
      this.audio.playReelTick?.();
    }

    // Left reel (0) stops first
    if (!this.reelStopped[0]) {
      this.reelPositions[0] += this.reelSpeeds[0] * dt;
      this._applyScrollingY(0, this.reelPositions[0]);
      if (this.spinTimer >= plan.leftStopAt) {
        this._stopReel(0, plan.targets[0]);
      }
    }

    // Right reel (2) stops second -> triggers tenpai / reach!
    if (!this.reelStopped[2]) {
      this.reelPositions[2] += this.reelSpeeds[2] * dt;
      this._applyScrollingY(2, this.reelPositions[2]);
      if (this.spinTimer >= plan.rightStopAt) {
        this._stopReel(2, plan.targets[2]);
        if (plan.targets[0] === plan.targets[2] && !plan.reachTriggered) {
          plan.reachTriggered = true;
          this._setReelColClasses(['reach-hold', 'reach-spotlight', 'reach-hold']);
          this.audio.playReach?.(plan.isSuperReach);
          if (plan.isSuperReach) {
            this.dom.reachLaser.classList.remove('hidden');
            this.dom.slotBanner.textContent = '⚡ TRINITY SUPER REACH!!';
            this._showBadge('🌈 SUPER REACH!!', 'super', 1.0);
          } else {
            this.dom.slotBanner.textContent = '⚡ REACH!!';
            this._showBadge('⚡ REACH!!', '', 0.75);
          }
        }
      }
    }

    // Center reel (1) stops last (with dramatic slow-crawl during reach!)
    if (!this.reelStopped[1]) {
      if (plan.reachTriggered && this.spinTimer >= plan.reachHoldEnd) {
        plan.crawlStarted = true;
        const crawlDur = plan.centerStopAt - plan.reachHoldEnd;
        const progress = Math.max(0, Math.min(1, (this.spinTimer - plan.reachHoldEnd) / crawlDur));
        // Ease-out cubic (with extra dramatic tail in super reach)
        const eased = plan.isSuperReach
          ? 1 - Math.pow(1 - progress, 3.6)
          : 1 - Math.pow(1 - progress, 2.7);
        const curCellFloat = plan.crawlStartIdx + eased * plan.crawlCells;
        const curCellInt = Math.floor(curCellFloat);
        if (curCellInt !== this.lastCrawlCell) {
          this.lastCrawlCell = curCellInt;
          this.audio.playReachCrawlTick?.(progress);
        }
        // Map fractional cell index cleanly into the middle copy scroll range
        const scrollPx = (curCellFloat - 1) * CELL_H;
        this._applyScrollingY(1, scrollPx);
      } else {
        this.reelPositions[1] += this.reelSpeeds[1] * dt;
        this._applyScrollingY(1, this.reelPositions[1]);
      }

      if (this.spinTimer >= plan.centerStopAt) {
        this._stopReel(1, plan.targets[1]);
      }
    }

    // After all 3 reels have stopped: handle Upgrade Chance or Win/Miss Hold!
    if (this.reelStopped.every(Boolean)) {
      if (!plan.celebrationStarted) {
        if (plan.upgradePhase === 'wait') {
          plan.upgradePhase = 'show_even';
          plan.upgradeTimer = 0.85;
          this._setReelColClasses(['reach-hold', 'reach-hold', 'reach-hold']);
          this.dom.slotBanner.textContent = `${plan.targets[0]}${plan.targets[0]}${plan.targets[0]} 揃い…!?`;
          return;
        }
        if (plan.upgradePhase === 'show_even') {
          plan.upgradeTimer -= dt;
          if (plan.upgradeTimer > 0) return;
          plan.upgradePhase = 'respin';
          plan.upgradeTimer = 0.72;
          this.dom.slotBanner.textContent = '⚡ UPGRADE CHANCE!!';
          this._showBadge('⚡ 昇格チャンス!!', 'super', 0.72);
          this.audio.playUpgrade?.();
          return;
        }
        if (plan.upgradePhase === 'respin') {
          plan.upgradeTimer -= dt;
          if (plan.upgradeTimer > 0) {
            const p = plan.upgradeTimer * 18;
            for (let i = 0; i < 3; i++) this._applyScrollingY(i, p * CELL_H);
            return;
          }
          plan.upgradePhase = 'done';
          const upgraded = Math.random() < 0.14 ? '7' : ['1', '3', '5'][Math.floor(Math.random() * 3)];
          plan.symbol = upgraded;
          for (let i = 0; i < 3; i++) this._applyReelSymbol(i, upgraded);
          this.audio.playReelStop?.(2);
        }

        // Enter Celebration or Near-Miss / Normal Hold so results are never skipped!
        plan.celebrationStarted = true;
        this.dom.reachLaser.classList.add('hidden');
        if (plan.win) {
          this._applyWinAndCelebrate(plan);
        } else if (plan.isReach) {
          this.audio.playNearMiss?.();
          this._setReelColClasses([null, null, null]);
          this.dom.slotBanner.textContent = '惜しい!! あと1コマ…！';
          this._showBadge('惜しいっ!!', 'miss', 0.95);
          plan.celebrationEndAt = this.spinTimer + 0.95;
        } else {
          this._setReelColClasses([null, null, null]);
          this.dom.slotBanner.textContent =
            this.stocks.length > 0 ? 'ハズレ — NEXT SPIN' : 'START CHECKER にメダルを入れよう！';
          plan.celebrationEndAt = this.spinTimer + 0.70;
        }
        return;
      }

      if (this.spinTimer >= plan.celebrationEndAt) {
        this.spinning = false;
        this._clearVisualEffects();
        this.pendingPause = 0.12;
      }
    }
  }

  _applyWinAndCelebrate(plan) {
    const sym = plan.symbol;
    const mult = this.getStockMultiplier();
    this._setReelColClasses(['win-celebrate', 'win-celebrate', 'win-celebrate']);
    let holdSec = 2.05;

    if (sym === '2' || sym === '4' || sym === '6') {
      const medals = Math.round(24 * mult);
      if (this.mode === 'legend') {
        if (Math.random() < 0.35) this.mode = 'normal';
      } else if (this.mode === 'super') {
        this.mode = 'normal';
      }
      this.audio.playSlotWin?.('even');
      this.dom.slotBanner.textContent = `🎉 ${sym}${sym}${sym} WIN! +${medals} 枚`;
      this._showBadge(`🎉 ${sym}${sym}${sym} +${medals}枚`, '', holdSec);
      this.callbacks.onWin?.({ type: 'even', symbol: sym, medals });
      if (this.stockLevel > 1) this.stockLevel = Math.max(1, this.stockLevel - 1);
    } else if (sym === '1' || sym === '3' || sym === '5') {
      const medals = Math.round(32 * mult);
      if (this.mode !== 'legend') this.mode = 'super';
      this.audio.playSlotWin?.('odd');
      this.dom.slotBanner.textContent = `🔥 ${sym}${sym}${sym} SUPER! +${medals} 枚`;
      this._showBadge(`🔥 SUPER +${medals}枚`, 'super', holdSec);
      this.callbacks.onWin?.({ type: 'odd', symbol: sym, medals });
    } else if (sym === 'ORB') {
      this.audio.playSlotWin?.('orb');
      this.dom.slotBanner.textContent = '🔮 ORB WIN! オーブ払い出し！';
      this._showBadge('🔮 ORB WIN! +15枚', 'super', holdSec);
      this.callbacks.onWin?.({ type: 'orb', symbol: sym, medals: 15 });
    } else if (sym === 'CRYSTAL') {
      const crystals = Math.random() < 0.45 ? 3 : 2;
      this.audio.playSlotWin?.('crystal');
      this.dom.slotBanner.textContent = '💎 CRYSTAL WIN! ピザ育成！';
      this._showBadge('💎 CRYSTAL WIN!', 'super', holdSec);
      this.callbacks.onWin?.({ type: 'crystal', symbol: sym, crystals });
    } else if (sym === 'DIRECT') {
      holdSec = 2.1;
      this.audio.playSlotWin?.('direct');
      this.dom.slotBanner.textContent = '🎯 DIRECT!! STATION CHALLENGE 突入！';
      this._showBadge('🎯 DIRECT SC!!', 'super', holdSec);
      this.callbacks.onWin?.({ type: 'direct', symbol: sym });
    } else if (sym === '7') {
      holdSec = 2.55;
      this.mode = 'legend';
      this.audio.playSlotWin?.('legend');
      this.dom.slotBanner.textContent = '👑 777 LEGEND MODE 突入!! +120枚';
      this._showBadge('👑 777 LEGEND!! +120枚', 'super', holdSec);
      this.callbacks.onWin?.({ type: 'legend', symbol: sym, medals: 120 });
    }

    if (this.mode === 'legend' && sym !== '7' && Math.random() < 0.18) {
      this.mode = 'super';
      this.callbacks.onLog?.('LEGEND MODE 終了 → SUPER MODE 継続');
    }

    this.renderStatus();
    plan.celebrationEndAt = this.spinTimer + holdSec;
  }
}
