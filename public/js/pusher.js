// 2.5D arcade medal pusher table with moving START CHECKER, orbs, crystals, and JP fountain

const TABLE_W = 680;
const TABLE_H = 500;
const FIELD_LEFT = 86;
const FIELD_RIGHT = 594;
const FIELD_TOP = 64;
const FIELD_BOTTOM = 434;
const PUSHER_MIN_Y = 128;
const PUSHER_MAX_Y = 232;

export class PusherTable {
  constructor(audio, callbacks) {
    this.audio = audio;
    this.callbacks = callbacks; // { onChecker, onOrbDrop, onCollect, onGutter }

    this.aim = 0; // -1 left, 0 center, 1 right
    this.aimVisualX = TABLE_W / 2;

    this.pusherPhase = 0;
    this.pusherY = 180;
    this.prevPusherY = 180;

    this.checkerX = TABLE_W / 2;
    this.checkerPhase = 0;
    this.checkerWidth = 76;
    this.checkerFlash = 0;

    this.items = []; // { id, type: 'medal'|'big'|'crystal'|'orb', x, y, r, vx, vy, z, vz, val }
    this.particles = [];
    this.floats = [];
    this.nextId = 1;

    this.fountainQueue = []; // { type, delay }
    this.fountainTimer = 0;

    this._seedInitialField();
  }

  _seedInitialField() {
    this.items = [];
    // Populate a rich arcade bed of gold medals + a few big medals + 1 ready orb!
    for (let i = 0; i < 42; i++) {
      const row = Math.floor(i / 7);
      const col = i % 7;
      const x = FIELD_LEFT + 44 + col * 68 + (Math.random() - 0.5) * 26;
      const y = 205 + row * 34 + (Math.random() - 0.5) * 14;
      this.items.push({
        id: this.nextId++,
        type: i % 11 === 0 ? 'big' : 'medal',
        x,
        y: Math.min(FIELD_BOTTOM - 22, y),
        r: i % 11 === 0 ? 15 : 11.5,
        vx: 0,
        vy: 0,
        z: 0,
        vz: 0,
        val: i % 11 === 0 ? 5 : 1,
        angle: Math.random() * Math.PI * 2,
      });
    }

    // Place 2 crystals
    this.items.push({
      id: this.nextId++,
      type: 'crystal',
      x: FIELD_LEFT + 135,
      y: 332,
      r: 14,
      vx: 0,
      vy: 0,
      z: 0,
      vz: 0,
      val: 15,
      angle: 0,
    });
    this.items.push({
      id: this.nextId++,
      type: 'crystal',
      x: FIELD_RIGHT - 135,
      y: 298,
      r: 14,
      vx: 0,
      vy: 0,
      z: 0,
      vz: 0,
      val: 15,
      angle: 0,
    });

    // Place 1 prominent ORB about 62% forward so players enjoy an early SC!
    this.items.push({
      id: this.nextId++,
      type: 'orb',
      x: TABLE_W / 2,
      y: 306,
      r: 23,
      vx: 0,
      vy: 0,
      z: 0,
      vz: 0,
      val: 0,
      angle: 0,
    });
  }

  getOrbStats() {
    const orbs = this.items.filter((it) => it.type === 'orb');
    if (orbs.length === 0) return { count: 0, maxPct: 0, closestX: TABLE_W / 2 };
    let maxPct = 0;
    let closestX = orbs[0].x;
    for (const o of orbs) {
      const pct = Math.max(0, Math.min(99, Math.round(((o.y - 110) / (FIELD_BOTTOM - 110)) * 100)));
      if (pct >= maxPct) {
        maxPct = pct;
        closestX = o.x;
      }
    }
    return { count: orbs.length, maxPct, closestX };
  }

  getAimX(aim = this.aim) {
    if (aim < 0) return FIELD_LEFT + 108;
    if (aim > 0) return FIELD_RIGHT - 108;
    return TABLE_W / 2;
  }

  setAim(aim) {
    this.aim = Math.max(-1, Math.min(1, aim));
  }

  spawnPlayerDrop(offsetIndex = 0, spreadTotal = 1) {
    const base = this.getAimX(this.aim);
    const spread = spreadTotal > 1 ? (offsetIndex - (spreadTotal - 1) / 2) * 34 : 0;
    const x = Math.max(FIELD_LEFT + 28, Math.min(FIELD_RIGHT - 28, base + spread + (Math.random() - 0.5) * 14));
    this.items.push({
      id: this.nextId++,
      type: 'medal',
      x,
      y: FIELD_TOP + 12,
      r: 11.5,
      vx: (Math.random() - 0.5) * 28,
      vy: 145 + Math.random() * 28,
      z: 36,
      vz: 40,
      val: 1,
      angle: Math.random() * Math.PI * 2,
      fromPlayer: true,
    });
    this._spark(x, FIELD_TOP + 18, '#ffe680', 4);
  }

  spawnOrb(x = null) {
    const targetX = x ?? TABLE_W / 2 + (Math.random() - 0.5) * 140;
    this.items.push({
      id: this.nextId++,
      type: 'orb',
      x: Math.max(FIELD_LEFT + 60, Math.min(FIELD_RIGHT - 60, targetX)),
      y: FIELD_TOP + 34,
      r: 23,
      vx: (Math.random() - 0.5) * 20,
      vy: 96,
      z: 60,
      vz: 10,
      val: 0,
      angle: 0,
    });
    this._addFloat(targetX, FIELD_TOP + 62, '🔮 ORB DROP!', '#6cecff', 16);
    this._spark(targetX, FIELD_TOP + 36, '#38d9ff', 14);
  }

  spawnCrystal(count = 2) {
    for (let i = 0; i < count; i++) {
      const x = FIELD_LEFT + 90 + Math.random() * (FIELD_RIGHT - FIELD_LEFT - 180);
      this.items.push({
        id: this.nextId++,
        type: 'crystal',
        x,
        y: FIELD_TOP + 30 + Math.random() * 24,
        r: 14,
        vx: (Math.random() - 0.5) * 35,
        vy: 110 + Math.random() * 35,
        z: 50,
        vz: 20,
        val: 15,
        angle: Math.random() * Math.PI,
      });
      this._spark(x, FIELD_TOP + 34, '#c77dff', 8);
    }
  }

  enqueuePayout(medals, isJackpot = false) {
    // Hybrid payout: cap visual rain to keep performance crisp while still showering big coins
    const bigCount = Math.min(isJackpot ? 24 : 10, Math.floor(medals / 12));
    const smallCount = Math.min(isJackpot ? 36 : 16, Math.max(4, Math.floor((medals - bigCount * 5) / 2)));
    for (let i = 0; i < bigCount; i++) {
      this.fountainQueue.push({ type: 'big', val: 5 });
    }
    for (let i = 0; i < smallCount; i++) {
      this.fountainQueue.push({ type: 'medal', val: 1 });
    }
    if (isJackpot) {
      this.fountainQueue.push({ type: 'orb', val: 0 });
    }
  }

  _spawnFountainItem(entry) {
    const x = FIELD_LEFT + 60 + Math.random() * (FIELD_RIGHT - FIELD_LEFT - 120);
    if (entry.type === 'orb') {
      this.spawnOrb(x);
      return;
    }
    const isBig = entry.type === 'big';
    this.items.push({
      id: this.nextId++,
      type: entry.type,
      x,
      y: FIELD_TOP + 18,
      r: isBig ? 15 : 11.5,
      vx: (Math.random() - 0.5) * 90,
      vy: 145 + Math.random() * 90,
      z: 55 + Math.random() * 25,
      vz: 40,
      val: entry.val,
      angle: Math.random() * Math.PI * 2,
    });
    this._spark(x, FIELD_TOP + 22, isBig ? '#fff2a6' : '#f5be35', 3);
  }

  _spark(x, y, color, count = 6) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        color,
        r: 2 + Math.random() * 3,
      });
    }
  }

  _addFloat(x, y, text, color = '#ffe680', size = 14) {
    this.floats.push({ x, y, text, color, size, life: 0.95, maxLife: 0.95 });
  }

  update(dt) {
    // Smooth aim indicator
    const targetAimX = this.getAimX(this.aim);
    this.aimVisualX += (targetAimX - this.aimVisualX) * Math.min(1, dt * 14);

    // Reciprocating pusher bar
    this.prevPusherY = this.pusherY;
    this.pusherPhase += dt * 1.65;
    this.pusherY = PUSHER_MIN_Y + ((Math.sin(this.pusherPhase) + 1) * 0.5) * (PUSHER_MAX_Y - PUSHER_MIN_Y);
    const pusherDelta = this.pusherY - this.prevPusherY;

    // Moving START CHECKER gate
    this.checkerPhase += dt * 1.25;
    this.checkerX = TABLE_W / 2 + Math.sin(this.checkerPhase) * 165;
    if (this.checkerFlash > 0) this.checkerFlash = Math.max(0, this.checkerFlash - dt * 2.8);

    // Drain fountain queue
    if (this.fountainQueue.length > 0) {
      this.fountainTimer -= dt;
      if (this.fountainTimer <= 0) {
        this.fountainTimer = 0.055;
        this._spawnFountainItem(this.fountainQueue.shift());
      }
    }

    // Update items
    const items = this.items;
    for (const it of items) {
      if (it.z > 0 || it.vz !== 0) {
        it.vz -= 420 * dt;
        it.z += it.vz * dt;
        if (it.z <= 0) {
          it.z = 0;
          it.vz = 0;
        }
      }

      it.x += it.vx * dt;
      it.y += it.vy * dt;
      if (it.type === 'orb') {
        const moveDist = Math.hypot(it.vx, it.vy) * dt;
        it.angle += (it.vx >= 0 ? 1 : -1) * (moveDist / Math.max(8, it.r)) * 1.6;
        if (pusherDelta > 0 && it.y > 160) it.angle += pusherDelta * 0.08;
      }
      it.vx *= Math.pow(0.06, dt);
      it.vy *= Math.pow(0.08, dt);

      // Pusher face pushes items forward smoothly
      if (pusherDelta > 0 && it.y - it.r <= this.pusherY + 8 && it.y >= this.pusherY - 26 && it.z < 12) {
        it.y = Math.max(it.y, this.pusherY + it.r + 1);
        it.vy = Math.max(it.vy, (pusherDelta / Math.max(0.008, dt)) * 0.85);
      }

      // Check START CHECKER hit for falling player medals
      if (it.fromPlayer && !it.checked && it.y >= 112 && it.y <= 156) {
        if (Math.abs(it.x - this.checkerX) <= this.checkerWidth * 0.56) {
          it.checked = true;
          this.checkerFlash = 1.0;
          this._spark(it.x, it.y, '#38d9ff', 10);
          this._addFloat(it.x, it.y - 12, 'CHECKER!', '#7ef0ff', 13);
          this.audio.playChecker();
          this.callbacks.onChecker?.();
        }
      }

      // Keep top wall
      if (it.y < FIELD_TOP + it.r) {
        it.y = FIELD_TOP + it.r;
        it.vy = Math.abs(it.vy) * 0.35;
      }

      // Gentle pusher-edge assist so orbs steadily advance when medals fall
      if (it.type === 'orb' && it.y > 160 && pusherDelta > 0) {
        it.y += pusherDelta * 0.14;
      }
    }

    // Soft circle-circle collisions (2 iterations for crisp stacking push)
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < items.length; i++) {
        const a = items[i];
        for (let j = i + 1; j < items.length; j++) {
          const b = items[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r - 1.5;
          const distSq = dx * dx + dy * dy;
          if (distSq > 0 && distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.5;
            const aMass = a.type === 'orb' ? 2.4 : a.type === 'big' ? 1.4 : 1;
            const bMass = b.type === 'orb' ? 2.4 : b.type === 'big' ? 1.4 : 1;
            const totalM = aMass + bMass;
            a.x -= nx * overlap * (bMass / totalM) * 1.1;
            a.y -= ny * overlap * (bMass / totalM) * 1.1;
            b.x += nx * overlap * (aMass / totalM) * 1.1;
            b.y += ny * overlap * (aMass / totalM) * 1.1;

            // Forward momentum transfer feels great in a pusher game!
            if (Math.abs(ny) > 0.25) {
              if (a.y < b.y) b.vy = Math.max(b.vy, a.vy * 0.65 + (pusherDelta > 0 ? 18 : 0));
              else a.vy = Math.max(a.vy, b.vy * 0.65 + (pusherDelta > 0 ? 18 : 0));
            }
          }
        }
      }
    }

    // Limit total items softly (keep orbs & crystals!)
    if (items.length > 135) {
      const idx = items.findIndex((it) => it.type === 'medal' && it.y < 230);
      if (idx >= 0) items.splice(idx, 1);
    }

    // Check front drop & side gutters
    const surviving = [];
    for (const it of items) {
      if (it.y > FIELD_BOTTOM) {
        if (it.type === 'orb') {
          this.audio.playOrbDrop();
          this._spark(it.x, FIELD_BOTTOM - 8, '#38d9ff', 22);
          this._addFloat(it.x, FIELD_BOTTOM - 28, '🔮 STATION CHALLENGE!!', '#fff3a8', 18);
          this.callbacks.onOrbDrop?.();
        } else if (it.type === 'crystal') {
          this.audio.playCollect(true);
          this._spark(it.x, FIELD_BOTTOM - 6, '#d08aff', 14);
          this._addFloat(it.x, FIELD_BOTTOM - 20, `💎 +${it.val}`, '#e7b8ff', 15);
          this.callbacks.onCollect?.(it.val, 'crystal');
        } else {
          this.audio.playCollect(it.type === 'big');
          this._spark(it.x, FIELD_BOTTOM - 4, '#ffe680', it.type === 'big' ? 8 : 4);
          if (it.type === 'big') this._addFloat(it.x, FIELD_BOTTOM - 18, `+${it.val}`, '#fff2a6', 14);
          this.callbacks.onCollect?.(it.val, it.type);
        }
        continue;
      }

      if (it.x < FIELD_LEFT || it.x > FIELD_RIGHT) {
        if (it.type === 'orb') {
          // Gently bounce orbs back inside so players never lose an orb to gutters!
          it.x = it.x < FIELD_LEFT ? FIELD_LEFT + it.r + 4 : FIELD_RIGHT - it.r - 4;
          it.vx = -it.vx * 0.5;
          surviving.push(it);
        } else {
          this.callbacks.onGutter?.(Math.max(1, it.val));
          this._spark(it.x < FIELD_LEFT ? FIELD_LEFT : FIELD_RIGHT, it.y, '#ff809a', 4);
        }
        continue;
      }
      surviving.push(it);
    }
    this.items = surviving;

    // Particles & floating texts
    this.particles = this.particles.filter((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      return p.life > 0;
    });
    this.floats = this.floats.filter((f) => {
      f.life -= dt;
      f.y -= 36 * dt;
      return f.life > 0;
    });
  }

  render(ctx) {
    ctx.save();
    // Cabinet background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, TABLE_H);
    bgGrad.addColorStop(0, '#131936');
    bgGrad.addColorStop(0.5, '#0c1228');
    bgGrad.addColorStop(1, '#090c1c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, TABLE_W, TABLE_H);

    // Side JP gutter rails
    this._drawGutter(ctx, 0, FIELD_LEFT, '← JP UP');
    this._drawGutter(ctx, FIELD_RIGHT, TABLE_W - FIELD_RIGHT, 'JP UP →');

    // Main pusher bed (slightly trapezoidal feel via subtle gradient & lane stripes)
    const bedGrad = ctx.createLinearGradient(0, FIELD_TOP, 0, FIELD_BOTTOM);
    bedGrad.addColorStop(0, '#1a234a');
    bedGrad.addColorStop(0.45, '#1e2c5c');
    bedGrad.addColorStop(1, '#151e40');
    ctx.fillStyle = bedGrad;
    ctx.fillRect(FIELD_LEFT, FIELD_TOP, FIELD_RIGHT - FIELD_LEFT, FIELD_BOTTOM - FIELD_TOP);

    // Subtle decorative gold grid on table bed
    ctx.strokeStyle = 'rgba(255, 214, 102, 0.08)';
    ctx.lineWidth = 1;
    for (let x = FIELD_LEFT + 64; x < FIELD_RIGHT; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, FIELD_TOP);
      ctx.lineTo(x, FIELD_BOTTOM);
      ctx.stroke();
    }
    for (let y = FIELD_TOP + 54; y < FIELD_BOTTOM; y += 54) {
      ctx.beginPath();
      ctx.moveTo(FIELD_LEFT, y);
      ctx.lineTo(FIELD_RIGHT, y);
      ctx.stroke();
    }

    // Gold rails border
    ctx.strokeStyle = '#d8a632';
    ctx.lineWidth = 4;
    ctx.strokeRect(FIELD_LEFT, FIELD_TOP, FIELD_RIGHT - FIELD_LEFT, FIELD_BOTTOM - FIELD_TOP);

    // Upper Pusher Reciprocating Bar
    const pGrad = ctx.createLinearGradient(0, this.pusherY - 58, 0, this.pusherY + 8);
    pGrad.addColorStop(0, '#2a376c');
    pGrad.addColorStop(0.75, '#475c9e');
    pGrad.addColorStop(0.88, '#ffd966');
    pGrad.addColorStop(1, '#9e680c');
    ctx.fillStyle = pGrad;
    ctx.fillRect(FIELD_LEFT + 3, this.pusherY - 58, FIELD_RIGHT - FIELD_LEFT - 6, 66);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(FIELD_LEFT + 3, this.pusherY - 12, FIELD_RIGHT - FIELD_LEFT - 6, 4);

    // Front Drop Edge Glow
    const edgeGrad = ctx.createLinearGradient(0, FIELD_BOTTOM - 16, 0, FIELD_BOTTOM + 24);
    edgeGrad.addColorStop(0, 'rgba(255, 224, 102, 0)');
    edgeGrad.addColorStop(0.55, 'rgba(255, 210, 63, 0.35)');
    edgeGrad.addColorStop(1, 'rgba(255, 160, 0, 0.05)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(FIELD_LEFT, FIELD_BOTTOM - 16, FIELD_RIGHT - FIELD_LEFT, 40);

    // Moving START CHECKER gate
    const cx = this.checkerX;
    const cy = 132;
    const cw = this.checkerWidth;
    ctx.save();
    ctx.shadowColor = this.checkerFlash > 0 ? '#ffffff' : '#24d2ff';
    ctx.shadowBlur = this.checkerFlash > 0 ? 28 : 14;
    ctx.fillStyle = this.checkerFlash > 0 ? '#fff5a6' : 'rgba(18, 180, 255, 0.32)';
    ctx.strokeStyle = this.checkerFlash > 0 ? '#fff' : '#6ae6ff';
    ctx.lineWidth = 3;
    this._roundRect(ctx, cx - cw / 2, cy - 14, cw, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e8fbff';
    ctx.font = '900 10px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', cx, cy);
    ctx.restore();

    // Aim Shooter Nozzle (top)
    this._drawNozzle(ctx, this.aimVisualX, 28);

    // Draw items sorted by y + z so foreground overlaps naturally
    const sorted = [...this.items].sort((a, b) => a.y - b.y || a.z - b.z);
    for (const it of sorted) {
      this._drawItem(ctx, it);
    }

    // Bottom payout tray label
    ctx.fillStyle = 'rgba(255, 232, 140, 0.85)';
    ctx.font = '900 11px Orbitron, Noto Sans JP, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('▼ ここから落下で獲得（🔮 オーブ落下で STATION CHALLENGE！） ▼', TABLE_W / 2, FIELD_BOTTOM + 28);

    // Particles
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating callouts
    for (const f of this.floats) {
      const a = Math.max(0, f.life / f.maxLife);
      ctx.globalAlpha = a;
      ctx.font = `900 ${f.size}px Orbitron, Noto Sans JP, sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 4;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  _drawGutter(ctx, x, w, label) {
    ctx.fillStyle = 'rgba(255, 59, 92, 0.09)';
    ctx.fillRect(x, FIELD_TOP, w, FIELD_BOTTOM - FIELD_TOP);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 168, 186, 0.65)';
    ctx.font = '900 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.translate(x + w / 2, FIELD_TOP + (FIELD_BOTTOM - FIELD_TOP) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(label, 0, 4);
    ctx.restore();
  }

  _drawNozzle(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    // Dashed aim guide
    ctx.strokeStyle = 'rgba(255, 226, 112, 0.25)';
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(0, 120);
    ctx.stroke();
    ctx.setLineDash([]);

    const g = ctx.createLinearGradient(-22, -14, 22, 20);
    g.addColorStop(0, '#fff2b2');
    g.addColorStop(0.5, '#f2be35');
    g.addColorStop(1, '#9e6208');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    this._roundRect(ctx, -24, -14, 48, 30, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#241402';
    ctx.font = '900 10px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DROP ▼', 0, 2);
    ctx.restore();
  }

  _drawItem(ctx, it) {
    const drawY = it.y - it.z * 0.45;
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(it.x, it.y + 5, it.r * (1 - it.z * 0.004), it.r * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    if (it.type === 'medal' || it.type === 'big') {
      const isBig = it.type === 'big';
      const g = ctx.createRadialGradient(it.x - it.r * 0.3, drawY - it.r * 0.3, 2, it.x, drawY, it.r);
      if (isBig) {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, '#ffea75');
        g.addColorStop(0.75, '#f59e0b');
        g.addColorStop(1, '#92400e');
      } else {
        g.addColorStop(0, '#fff6be');
        g.addColorStop(0.45, '#f2be35');
        g.addColorStop(1, '#a36609');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isBig ? '#fff8cc' : 'rgba(255,244,180,0.85)';
      ctx.lineWidth = isBig ? 2 : 1.2;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130, 74, 0, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r * 0.66, 0, Math.PI * 2);
      ctx.stroke();

      if (isBig) {
        ctx.fillStyle = '#4a2600';
        ctx.font = '900 11px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('5', it.x, drawY + 0.5);
      }
      return;
    }

    if (it.type === 'crystal') {
      ctx.save();
      ctx.translate(it.x, drawY);
      ctx.shadowColor = '#c77dff';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#d89bff';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -it.r);
      ctx.lineTo(it.r * 0.86, -it.r * 0.15);
      ctx.lineTo(it.r * 0.55, it.r * 0.9);
      ctx.lineTo(-it.r * 0.55, it.r * 0.9);
      ctx.lineTo(-it.r * 0.86, -it.r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (it.type === 'orb') {
      const pct = Math.max(0, Math.min(99, Math.round(((it.y - 110) / (FIELD_BOTTOM - 110)) * 100)));
      ctx.save();
      // Progress ring around orb
      ctx.strokeStyle = 'rgba(56, 217, 255, 0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r + 6, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = pct >= 75 ? '#ffe066' : '#38d9ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r + 6, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100);
      ctx.stroke();

      // Orb sphere
      ctx.shadowColor = '#38d9ff';
      ctx.shadowBlur = 18;
      const g = ctx.createRadialGradient(it.x - 8, drawY - 8, 3, it.x, drawY, it.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.32, '#86f2ff');
      g.addColorStop(0.7, '#0f8cff');
      g.addColorStop(1, '#102169');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e0fbff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Rotating 2D orb energy bands for rolling feel
      ctx.save();
      ctx.beginPath();
      ctx.arc(it.x, drawY, it.r - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(it.x, drawY);
      ctx.rotate(it.angle || 0);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, it.r * 0.9, it.r * 0.34, 0.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 232, 118, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, it.r * 0.85, it.r * 0.3, -0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#071436';
      ctx.font = '900 10px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${pct}%`, it.x, drawY + 0.5);
      ctx.restore();
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
