// Procedural Web Audio synthesizer for TRINITY FORTUNE

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _tone(freq, dur = 0.12, type = 'triangle', vol = 0.12, delay = 0, slideTo = null) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + Math.min(0.015, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playDrop() {
    this.unlock();
    const base = 1040 + Math.random() * 140;
    this._tone(base, 0.075, 'sine', 0.07, 0, base * 0.72);
    this._tone(base * 1.5, 0.05, 'triangle', 0.04, 0.01);
  }

  playCollect(isBig = false) {
    if (isBig) {
      this._tone(880, 0.08, 'triangle', 0.1, 0);
      this._tone(1320, 0.12, 'triangle', 0.1, 0.05);
    } else {
      const f = 1420 + Math.random() * 280;
      this._tone(f, 0.06, 'sine', 0.065, 0, f * 1.12);
    }
  }

  playChecker() {
    this._tone(587.33, 0.07, 'square', 0.05, 0);
    this._tone(880, 0.09, 'square', 0.05, 0.05);
    this._tone(1174.66, 0.14, 'triangle', 0.09, 0.1);
  }

  playReelTick() {
    this._tone(320 + Math.random() * 60, 0.03, 'triangle', 0.03, 0);
  }

  playReelStop(index = 0) {
    const pitch = [196, 220, 261.63][index] || 220;
    this._tone(pitch, 0.09, 'square', 0.07, 0, pitch * 0.6);
  }

  playReach(isSuper = false) {
    if (isSuper) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        this._tone(f, 0.18, 'sawtooth', 0.075, i * 0.055);
      });
    } else {
      this._tone(523.25, 0.16, 'triangle', 0.1, 0);
      this._tone(659.25, 0.22, 'triangle', 0.1, 0.1);
    }
  }

  playFreeze() {
    this._tone(110, 0.75, 'sawtooth', 0.14, 0, 52);
    this._tone(55, 0.85, 'sine', 0.2, 0.04, 36);
    this._tone(880, 0.35, 'triangle', 0.08, 0.52);
    this._tone(1320, 0.5, 'triangle', 0.1, 0.65);
  }

  playSlotWin(tier = 'even') {
    if (tier === 'legend' || tier === 'direct') {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
      notes.forEach((f, i) => this._tone(f, 0.26, 'sawtooth', 0.07, i * 0.065));
      return;
    }
    if (tier === 'odd' || tier === 'crystal' || tier === 'orb') {
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((f, i) => this._tone(f, 0.2, 'triangle', 0.11, i * 0.06));
      return;
    }
    this._tone(523.25, 0.14, 'triangle', 0.1, 0);
    this._tone(659.25, 0.2, 'triangle', 0.1, 0.07);
  }

  playUpgrade() {
    [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
      this._tone(f, 0.16, 'sawtooth', 0.07, i * 0.05);
    });
  }

  playOrbDrop() {
    this._tone(392, 0.12, 'sine', 0.14, 0, 784);
    this._tone(523.25, 0.14, 'triangle', 0.12, 0.09);
    this._tone(783.99, 0.22, 'triangle', 0.14, 0.18);
    this._tone(1046.5, 0.3, 'triangle', 0.12, 0.27);
  }

  playLaunch() {
    this.unlock();
    this._tone(240, 0.22, 'sawtooth', 0.09, 0, 720);
    this._tone(480, 0.12, 'triangle', 0.08, 0.05, 960);
  }

  playBounce() {
    const f = 540 + Math.random() * 240;
    this._tone(f, 0.045, 'triangle', 0.05, 0, f * 0.7);
  }

  playPegHit(boost = 1) {
    const base = 780 + Math.random() * 260 + boost * 160;
    this._tone(base, 0.055, 'sine', 0.065, 0, base * 0.78);
    this._tone(base * 1.6, 0.035, 'triangle', 0.025, 0.004);
  }

  playChargeTick(power = 0.5) {
    const f = 260 + power * 520;
    this._tone(f, 0.04, 'triangle', 0.045, 0, f * 1.08);
  }

  playNudge() {
    this.unlock();
    this._tone(320, 0.14, 'sawtooth', 0.075, 0, 860);
    this._tone(520, 0.1, 'sine', 0.06, 0.02, 240);
  }

  playBumperHit() {
    const f = 960 + Math.random() * 220;
    this._tone(f, 0.09, 'sawtooth', 0.085, 0, f * 1.45);
    this._tone(f * 0.5, 0.08, 'triangle', 0.08, 0.01);
  }

  playReachCrawlTick(progress = 0) {
    const f = 420 + progress * 460;
    this._tone(f, 0.055, 'triangle', 0.07, 0, f * 1.05);
  }

  playNearMiss() {
    this._tone(330, 0.18, 'triangle', 0.08, 0, 220);
    this._tone(246.94, 0.25, 'sine', 0.06, 0.12, 196);
  }

  playPocket(excited = false) {
    if (excited) {
      [587.33, 880, 1174.66, 1567.98].forEach((f, i) => {
        this._tone(f, 0.22, 'sawtooth', 0.075, i * 0.055);
      });
    } else {
      this._tone(440, 0.12, 'triangle', 0.1, 0);
      this._tone(659.25, 0.18, 'triangle', 0.1, 0.07);
    }
  }

  playJpcEnter() {
    const fanfare = [392, 523.25, 659.25, 783.99, 659.25, 1046.5];
    fanfare.forEach((f, i) => {
      this._tone(f, i === fanfare.length - 1 ? 0.5 : 0.14, 'sawtooth', 0.085, i * 0.095);
    });
  }

  playCrimsonReach() {
    this._tone(220, 0.24, 'sawtooth', 0.1, 0, 196);
    this._tone(880, 0.18, 'square', 0.06, 0.05);
    this._tone(987.77, 0.24, 'square', 0.07, 0.18);
  }

  playJackpotFanfare() {
    const notes = [
      [523.25, 0.0, 0.18],
      [659.25, 0.12, 0.18],
      [783.99, 0.24, 0.18],
      [1046.5, 0.36, 0.35],
      [783.99, 0.62, 0.16],
      [1046.5, 0.76, 0.55],
      [1318.5, 0.92, 0.55],
      [1567.98, 1.08, 0.8],
    ];
    for (const [f, delay, dur] of notes) {
      this._tone(f, dur, 'sawtooth', 0.09, delay);
      this._tone(f * 0.5, dur, 'triangle', 0.08, delay);
    }
  }

  playRefill() {
    [440, 587.33, 880].forEach((f, i) => this._tone(f, 0.15, 'triangle', 0.1, i * 0.07));
  }
}
