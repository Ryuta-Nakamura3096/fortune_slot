import { SoundEngine } from './audio.js';
import { SlotMachine } from './slot.js';
import { PusherTable } from './pusher.js';
import { LotteryController, createInitialPizza } from './lotteries.js';

export const GAME_VERSION = '1.2.0';

const SAVE_KEY = 'trinity_fortune_save_v1';
const JP_BASE = { crimson: 1000, aqua: 1200, fortune: 1500 };

const $ = (id) => document.getElementById(id);

const dom = {
  versionBadge: $('versionBadge'),
  medalCount: $('medalCount'),
  bestMedals: $('bestMedals'),
  jpCount: $('jpCount'),
  trinityCrownBadge: $('trinityCrownBadge'),
  refillBtn: $('refillBtn'),
  autoBtn: $('autoBtn'),
  rulesBtn: $('rulesBtn'),
  muteBtn: $('muteBtn'),
  jpValCrimson: $('jpValCrimson'),
  jpValAqua: $('jpValAqua'),
  jpValFortune: $('jpValFortune'),
  jpCardCrimson: $('jpCardCrimson'),
  jpCardAqua: $('jpCardAqua'),
  jpCardFortune: $('jpCardFortune'),
  jpBadgeCrimson: $('jpBadgeCrimson'),
  jpBadgeAqua: $('jpBadgeAqua'),
  jpBadgeFortune: $('jpBadgeFortune'),
  modeBadge: $('modeBadge'),
  stockLevelText: $('stockLevelText'),
  slotFrame: $('slotFrame'),
  slotFreezeOverlay: $('slotFreezeOverlay'),
  reachLaser: $('reachLaser'),
  slotCutinBadge: $('slotCutinBadge'),
  reelStrips: [$('reelStrip0'), $('reelStrip1'), $('reelStrip2')],
  reelCols: Array.from(document.querySelectorAll('.reel-col')),
  slotBanner: $('slotBanner'),
  stockSlots: $('stockSlots'),
  legendInfo: $('legendInfo'),
  pizzaCanvas: $('pizzaCanvas'),
  orbStatusText: $('orbStatusText'),
  lastEventLog: $('lastEventLog'),
  cabinetCanvas: $('cabinetCanvas'),
  stageCutin: $('stageCutin'),
  lotteryPrompt: $('lotteryPrompt'),
  lotteryPromptTitle: $('lotteryPromptTitle'),
  lotteryPromptSub: $('lotteryPromptSub'),
  launchCenterBtn: $('launchCenterBtn'),
  aimLeftBtn: $('aimLeftBtn'),
  aimRightBtn: $('aimRightBtn'),
  aimDotLeft: $('aimDotLeft'),
  aimDotCenter: $('aimDotCenter'),
  aimDotRight: $('aimDotRight'),
  dropBtn: $('dropBtn'),
  dropBtnMain: $('dropBtnMain'),
  dropBtnSub: $('dropBtnSub'),
  wideBtn: $('wideBtn'),
  wideBtnText: $('wideBtnText'),
  autoBtnFooter: $('autoBtnFooter'),
  autoBtnFooterText: $('autoBtnFooterText'),
  rulesModal: $('rulesModal'),
  closeRulesBtn: $('closeRulesBtn'),
  jpOverlay: $('jpOverlay'),
  jpConfetti: $('jpConfetti'),
  jpWinCard: $('jpWinCard'),
  jpWinKind: $('jpWinKind'),
  jpWinSub: $('jpWinSub'),
  jpWinAmount: $('jpWinAmount'),
  jpCloseBtn: $('jpCloseBtn'),
};

// Persistent player state
const state = {
  medals: 300,
  bestMedals: 300,
  jpCount: 0,
  wonTypes: { crimson: false, aqua: false, fortune: false },
  jpValues: { ...JP_BASE },
  wideMode: false,
  autoPlay: false,
  dropHeld: false,
  dropCooldown: 0,
  autoDropTimer: 0,
  cutinTimer: 0,
  saveTimer: 0,
  jpCelebrating: false,
  jpCountAnim: null,
};

const audio = new SoundEngine();

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (typeof data.medals === 'number') state.medals = Math.max(0, Math.floor(data.medals));
    if (typeof data.bestMedals === 'number') state.bestMedals = Math.max(state.medals, Math.floor(data.bestMedals));
    if (typeof data.jpCount === 'number') state.jpCount = Math.max(0, Math.floor(data.jpCount));
    if (data.wonTypes) {
      state.wonTypes = {
        crimson: Boolean(data.wonTypes.crimson),
        aqua: Boolean(data.wonTypes.aqua),
        fortune: Boolean(data.wonTypes.fortune),
      };
    }
    if (data.jpValues) {
      state.jpValues = {
        crimson: Math.max(JP_BASE.crimson, Number(data.jpValues.crimson) || JP_BASE.crimson),
        aqua: Math.max(JP_BASE.aqua, Number(data.jpValues.aqua) || JP_BASE.aqua),
        fortune: Math.max(JP_BASE.fortune, Number(data.jpValues.fortune) || JP_BASE.fortune),
      };
    }
    return data;
  } catch {
    return null;
  }
}

function saveProgress() {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        medals: state.medals,
        bestMedals: state.bestMedals,
        jpCount: state.jpCount,
        wonTypes: state.wonTypes,
        jpValues: state.jpValues,
        pizza: lottery.pizza,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function setLog(msg) {
  dom.lastEventLog.textContent = msg;
}

function showCutin(text, durationMs = 1200) {
  dom.stageCutin.textContent = text;
  dom.stageCutin.classList.remove('hidden');
  state.cutinTimer = durationMs / 1000;
}

function bumpJp(amount = 1) {
  state.jpValues.crimson += amount * 0.25;
  state.jpValues.aqua += amount * 0.35;
  state.jpValues.fortune += amount * 0.5;
}

function addMedals(amount, showRain = false, isJackpot = false) {
  const n = Math.max(0, Math.floor(amount));
  state.medals += n;
  if (state.medals > state.bestMedals) state.bestMedals = state.medals;
  if (showRain && n > 0) pusher.enqueuePayout(n, isJackpot);
  renderHud();
}

function renderHud() {
  dom.versionBadge.textContent = `ver ${GAME_VERSION}`;
  dom.medalCount.textContent = String(state.medals);
  dom.bestMedals.textContent = String(state.bestMedals);
  dom.jpCount.textContent = String(state.jpCount);

  const allThree = state.wonTypes.crimson && state.wonTypes.aqua && state.wonTypes.fortune;
  dom.trinityCrownBadge.classList.toggle('hidden', !allThree);
  dom.jpBadgeCrimson.classList.toggle('won', state.wonTypes.crimson);
  dom.jpBadgeAqua.classList.toggle('won', state.wonTypes.aqua);
  dom.jpBadgeFortune.classList.toggle('won', state.wonTypes.fortune);

  dom.jpValCrimson.textContent = String(Math.floor(state.jpValues.crimson));
  dom.jpValAqua.textContent = String(Math.floor(state.jpValues.aqua));
  dom.jpValFortune.textContent = String(Math.floor(state.jpValues.fortune));

  dom.refillBtn.classList.toggle('hidden', state.medals >= 20);

  // Aim dots
  dom.aimDotLeft.classList.toggle('active', pusher.aim === -1);
  dom.aimDotCenter.classList.toggle('active', pusher.aim === 0);
  dom.aimDotRight.classList.toggle('active', pusher.aim === 1);

  // Wide & Auto buttons
  dom.wideBtn.classList.toggle('active-wide', state.wideMode);
  dom.wideBtnText.textContent = state.wideMode ? '3枚ワイド' : '1枚投入';
  dom.autoBtn.classList.toggle('active', state.autoPlay);
  dom.autoBtnFooter.classList.toggle('active', state.autoPlay);
  dom.autoBtnFooterText.textContent = state.autoPlay ? 'AUTO ON' : 'AUTO OFF';

  // Aim / Air Nudge buttons switch cleanly during lottery
  const nudgeMode = lottery.isActive();
  const nudgesLeft = lottery.getNudgesLeft();
  const canNudge = lottery.canNudge();
  dom.aimLeftBtn.classList.toggle('nudge-mode', canNudge);
  dom.aimRightBtn.classList.toggle('nudge-mode', canNudge);
  if (nudgeMode) {
    dom.aimLeftBtn.textContent = `🎲 左揺らし (${nudgesLeft})`;
    dom.aimRightBtn.textContent = `右揺らし (${nudgesLeft}) 🎲`;
  } else {
    dom.aimLeftBtn.textContent = '◀ 左狙い';
    dom.aimRightBtn.textContent = '右狙い ▶';
  }

  // Drop button label switches cleanly during lottery charge/launch
  const charging = lottery.isCharging();
  const launchMode = lottery.canLaunchBall();
  dom.dropBtn.classList.toggle('launch-mode', launchMode && !charging);
  dom.dropBtn.classList.toggle('charging-mode', charging);
  if (charging) {
    const pct = Math.round(lottery.getChargePower() * 100);
    dom.dropBtnMain.textContent = `⚡ ${pct}%`;
    dom.dropBtnSub.textContent = '離して発射！';
    dom.launchCenterBtn.textContent = `⚡ ${pct}% 離して発射！`;
  } else if (launchMode) {
    dom.dropBtnMain.textContent = '🎯 パワー発射';
    dom.dropBtnSub.textContent = '長押し調整 (Space)';
    dom.launchCenterBtn.textContent = '🎯 長押しパワー発射 (Space)';
  } else {
    dom.dropBtnMain.textContent = state.wideMode ? '● 3枚ワイド投入' : '● メダル投入';
    dom.dropBtnSub.textContent = '長押し連射 (Space)';
  }

  // Orb status
  const orb = pusher.getOrbStats();
  if (orb.count === 0) {
    dom.orbStatusText.textContent = '🔮 なし（スロットで獲得！）';
  } else {
    dom.orbStatusText.textContent = `🔮 ×${orb.count} (最前列 ${orb.maxPct}%)`;
  }
}

function triggerJackpotCelebration(color, amount, subText = 'CONGRATULATIONS!') {
  const meta = {
    crimson: { title: '🔥 CRIMSON JACKPOT!!', cardCls: '#ff3b5c' },
    aqua: { title: '💧 AQUA JACKPOT!!', cardCls: '#24d2ff' },
    fortune: { title: '🌟 FORTUNE JACKPOT!!', cardCls: '#ffd23f' },
  }[color];

  state.jpCount += 1;
  state.wonTypes[color] = true;
  state.jpValues[color] = JP_BASE[color];
  state.jpCelebrating = true;

  audio.playJackpotFanfare();
  addMedals(amount, true, true);
  setLog(`🎉 ${meta.title} +${amount} MEDALS!!`);

  dom.jpWinKind.textContent = meta.title;
  dom.jpWinSub.textContent = subText;
  dom.jpWinAmount.textContent = '0';
  dom.jpWinCard.style.borderColor = meta.cardCls;
  dom.jpOverlay.classList.remove('hidden');

  // Spawn CSS confetti
  dom.jpConfetti.innerHTML = '';
  const palette = ['#ff3b5c', '#24d2ff', '#ffd23f', '#fff', '#c77dff'];
  for (let i = 0; i < 60; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = palette[i % palette.length];
    piece.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;
    piece.style.animationDelay = `${Math.random() * 0.6}s`;
    dom.jpConfetti.appendChild(piece);
  }

  state.jpCountAnim = { target: amount, current: 0, speed: amount / 1.5 };
  saveProgress();
}

function closeJackpotOverlay() {
  if (!state.jpCelebrating) return;
  state.jpCelebrating = false;
  state.jpCountAnim = null;
  dom.jpOverlay.classList.add('hidden');
  renderHud();
}

const pusher = new PusherTable(audio, {
  onChecker: () => {
    slot.addStock(true);
  },
  onOrbDrop: () => {
    if (!lottery.isActive()) {
      lottery.startStationChallenge();
    } else {
      // Queue a small bonus if another orb falls mid-lottery
      addMedals(50, false);
      setLog('🔮 ボーナスオーブ落下！+50枚');
    }
    renderHud();
  },
  onCollect: (val) => {
    addMedals(val, false);
  },
  onGutter: (val) => {
    bumpJp(val);
  },
});

const lottery = new LotteryController(audio, {
  onGetJp: (color) => Math.floor(state.jpValues[color] || JP_BASE[color]),
  onAwardMedals: (amount, showRain = true) => {
    addMedals(amount, showRain);
  },
  onAwardOrb: () => {
    pusher.spawnOrb();
  },
  onJackpotWin: (color, amount, subText) => {
    triggerJackpotCelebration(color, amount, subText);
  },
  onPizzaChange: () => {
    saveProgress();
  },
  onCutin: showCutin,
  onPrompt: (info) => {
    if (!info) {
      dom.lotteryPrompt.classList.add('hidden');
      dom.launchCenterBtn.classList.add('hidden');
    } else {
      dom.lotteryPromptTitle.textContent = info.title;
      dom.lotteryPromptSub.textContent = info.sub;
      dom.lotteryPrompt.classList.remove('hidden');
      dom.launchCenterBtn.classList.toggle('hidden', !info.showLaunch);
    }
    renderHud();
  },
  onLog: setLog,
  onEnd: () => {
    renderHud();
    saveProgress();
  },
});

const slot = new SlotMachine(dom, audio, {
  canSpin: () => !lottery.isActive() && !state.jpCelebrating,
  onWin: (res) => {
    if (res.type === 'even' || res.type === 'odd') {
      addMedals(Math.floor(res.medals * 0.45), false);
      pusher.enqueuePayout(res.medals, false);
      setLog(`${res.symbol}${res.symbol}${res.symbol} 当選！+${res.medals}枚`);
    } else if (res.type === 'orb') {
      addMedals(res.medals, false);
      pusher.spawnOrb();
      setLog('🔮 スロットでオーブ当選！フィールドに払い出し！');
    } else if (res.type === 'crystal') {
      pusher.spawnCrystal(res.crystals || 2);
      const grew = lottery.growRandomPizzaSlice();
      setLog(grew ? '💎 クリスタル払い出し＆ピザ1マス成長！' : '💎 クリスタル大量払い出し！');
    } else if (res.type === 'direct') {
      setLog('🎯 DIRECT 当選！STATION CHALLENGE へ！');
      lottery.startStationChallenge();
    } else if (res.type === 'legend') {
      addMedals(60, false);
      pusher.enqueuePayout(100, true);
      showCutin('👑 777 LEGEND MODE!!', 1600);
      setLog('👑 777 当選！LEGEND MODE (80%継続) 突入！');
    }
    saveProgress();
  },
  onLog: setLog,
});

function dropMedalsOnce() {
  audio.unlock();
  if (state.jpCelebrating) {
    closeJackpotOverlay();
    return;
  }
  if (lottery.isActive()) {
    lottery.startCharge();
    return;
  }
  const cost = state.wideMode ? 3 : 1;
  if (state.medals < cost) {
    if (state.medals > 0) {
      state.medals -= 1;
      pusher.spawnPlayerDrop(0, 1);
      bumpJp(1);
      audio.playDrop();
      renderHud();
    } else {
      setLog('メダル不足！[R] または「無料補給 +200」で再開できます');
    }
    return;
  }

  state.medals -= cost;
  for (let i = 0; i < cost; i++) {
    pusher.spawnPlayerDrop(i, cost);
  }
  bumpJp(cost);
  audio.playDrop();
  renderHud();
}

function refillMedals() {
  if (state.medals >= 20) return;
  audio.unlock();
  audio.playRefill();
  addMedals(200, false);
  setLog('🪙 無料補給 +200 MEDALS！');
  saveProgress();
}

function toggleWide() {
  state.wideMode = !state.wideMode;
  renderHud();
}

function toggleAuto() {
  audio.unlock();
  state.autoPlay = !state.autoPlay;
  setLog(state.autoPlay ? '⚡ AUTO PLAY ON' : 'AUTO PLAY OFF');
  renderHud();
}

function toggleRules(force = null) {
  const isHidden = dom.rulesModal.classList.contains('hidden');
  const open = force !== null ? force : isHidden;
  dom.rulesModal.classList.toggle('hidden', !open);
}

// Event bindings
dom.aimLeftBtn.addEventListener('click', () => {
  if (lottery.isActive()) {
    lottery.nudge(-1);
  } else {
    pusher.setAim(pusher.aim - 1);
  }
  renderHud();
});
dom.aimRightBtn.addEventListener('click', () => {
  if (lottery.isActive()) {
    lottery.nudge(1);
  } else {
    pusher.setAim(pusher.aim + 1);
  }
  renderHud();
});

dom.dropBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (lottery.isActive()) {
    audio.unlock();
    lottery.startCharge();
    renderHud();
    return;
  }
  state.dropHeld = true;
  dropMedalsOnce();
  state.dropCooldown = 0.2;
});
window.addEventListener('pointerup', () => {
  state.dropHeld = false;
  if (lottery.isCharging()) {
    lottery.releaseLaunch();
    renderHud();
  }
});
dom.dropBtn.addEventListener('pointerleave', () => {
  state.dropHeld = false;
});

dom.launchCenterBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  lottery.startCharge();
  renderHud();
});
dom.launchCenterBtn.addEventListener('pointerup', (e) => {
  e.preventDefault();
  if (lottery.isCharging()) {
    lottery.releaseLaunch();
    renderHud();
  }
});
dom.wideBtn.addEventListener('click', toggleWide);
dom.autoBtn.addEventListener('click', toggleAuto);
dom.autoBtnFooter.addEventListener('click', toggleAuto);
dom.refillBtn.addEventListener('click', refillMedals);
dom.rulesBtn.addEventListener('click', () => toggleRules(true));
dom.closeRulesBtn.addEventListener('click', () => toggleRules(false));
dom.rulesModal.addEventListener('click', (e) => {
  if (e.target === dom.rulesModal) toggleRules(false);
});
dom.jpCloseBtn.addEventListener('click', closeJackpotOverlay);
dom.muteBtn.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  dom.muteBtn.textContent = muted ? '🔇' : '🔊';
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (!e.repeat) {
      if (!dom.rulesModal.classList.contains('hidden')) {
        toggleRules(false);
        return;
      }
      state.dropHeld = true;
      dropMedalsOnce();
      state.dropCooldown = 0.2;
    }
    return;
  }
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    e.preventDefault();
    if (lottery.isActive()) lottery.nudge(-1);
    else pusher.setAim(pusher.aim - 1);
    renderHud();
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    e.preventDefault();
    if (lottery.isActive()) lottery.nudge(1);
    else pusher.setAim(pusher.aim + 1);
    renderHud();
  } else if (e.code === 'ArrowUp' || e.code === 'KeyB') {
    e.preventDefault();
    toggleWide();
  } else if (e.code === 'KeyZ') {
    toggleAuto();
  } else if (e.code === 'KeyR') {
    refillMedals();
  } else if (e.code === 'KeyM') {
    audio.unlock();
    dom.muteBtn.textContent = audio.toggleMute() ? '🔇' : '🔊';
  } else if (e.code === 'KeyH') {
    toggleRules();
  } else if (e.code === 'Escape') {
    toggleRules(false);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    state.dropHeld = false;
    if (lottery.isCharging()) {
      lottery.releaseLaunch();
      renderHud();
    }
  }
});

// Initialize saved data
const loaded = loadSave();
if (loaded?.pizza) {
  lottery.loadPizza(loaded.pizza);
} else {
  lottery.loadPizza(createInitialPizza());
}
renderHud();

// Main RAF loop
const cabinetCtx = dom.cabinetCanvas.getContext('2d');
const pizzaCtx = dom.pizzaCanvas.getContext('2d');
let lastTime = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // Cutin timer
  if (state.cutinTimer > 0) {
    state.cutinTimer -= dt;
    if (state.cutinTimer <= 0) {
      dom.stageCutin.classList.add('hidden');
    }
  }

  // Jackpot count-up animation
  if (state.jpCountAnim) {
    state.jpCountAnim.current = Math.min(
      state.jpCountAnim.target,
      state.jpCountAnim.current + state.jpCountAnim.speed * dt
    );
    dom.jpWinAmount.textContent = String(Math.floor(state.jpCountAnim.current));
    if (state.jpCountAnim.current >= state.jpCountAnim.target) {
      state.jpCountAnim = null;
    }
  }

  // Continuous drop when held
  if (state.dropHeld && !lottery.isActive() && !state.jpCelebrating) {
    state.dropCooldown -= dt;
    if (state.dropCooldown <= 0) {
      dropMedalsOnce();
      state.dropCooldown = 0.2;
    }
  }

  // Smart AUTO play (tracks moving checker or closest orb)
  if (state.autoPlay && !lottery.isActive() && !state.jpCelebrating) {
    if (state.medals < 1) {
      refillMedals();
    }
    const checkerX = pusher.checkerX;
    if (checkerX < 255) pusher.setAim(-1);
    else if (checkerX > 425) pusher.setAim(1);
    else pusher.setAim(0);

    state.autoDropTimer -= dt;
    if (state.autoDropTimer <= 0) {
      dropMedalsOnce();
      state.autoDropTimer = 0.34;
    }
  }

  // Update subsystems
  pusher.update(dt);
  slot.update(dt);
  lottery.update(dt, state.autoPlay);

  // Periodic UI & save sync
  state.saveTimer += dt;
  if (state.saveTimer >= 1.2) {
    state.saveTimer = 0;
    renderHud();
    saveProgress();
  }

  // Render canvases
  pusher.render(cabinetCtx);
  if (lottery.isActive()) {
    lottery.renderStageOverlay(cabinetCtx);
  }
  lottery.renderPizza(pizzaCtx, dom.pizzaCanvas.width);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
