(function (root) {
  'use strict';

  const { GRID_SIZE, getPorts, idxOf } = root.AeonCore;

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255,
    };
  }

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function rgbToHex(r, g, b) {
    const part = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${part(r)}${part(g)}${part(b)}`;
  }

  function lerpHex(a, b, t) {
    const ca = hexToRgb(a);
    const cb = hexToRgb(b);
    return rgbToHex(lerp(ca.r, cb.r, t), lerp(ca.g, cb.g, t), lerp(ca.b, cb.b, t));
  }

  class AeonRenderer {
    constructor(canvas, container) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.container = container;

      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = 500;
      this.height = 500;
      this.boardX = 0;
      this.boardY = 0;
      this.boardSize = 440;
      this.cellSize = 70;
      this.pad = 12;

      this.tileAnims = new Map(); // tileId -> { angle, targetAngle, scale, flash }
      this.particles = [];
      this.pulses = [];
      this.clearedGhosts = [];
      this.popups = [];
      this.motes = [];
      this.loopHighlights = [];
      this.glassTheme = false;

      this.hoverCell = null; // { r, c }
      this.palette = { primary: '#0f766e', secondary: '#1d4ed8' };
      this.targetPalette = { primary: '#0f766e', secondary: '#1d4ed8' };
      this.colorWaves = [];
      this.boardFlash = 0;
      this.time = 0;

      this.resize();
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      const availW = Math.max(260, rect.width);
      const availH = Math.max(260, rect.height);
      const side = Math.floor(Math.min(availW, availH, 620));

      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = side;
      this.height = side;
      this.canvas.width = Math.floor(side * this.dpr);
      this.canvas.height = Math.floor(side * this.dpr);
      this.canvas.style.width = `${side}px`;
      this.canvas.style.height = `${side}px`;

      this.pad = Math.round(side * 0.042);
      this.boardSize = side - this.pad * 2;
      this.boardX = this.pad;
      this.boardY = this.pad;
      this.cellSize = this.boardSize / GRID_SIZE;
    }

    cellCenter(r, c) {
      return {
        x: this.boardX + (c + 0.5) * this.cellSize,
        y: this.boardY + (r + 0.5) * this.cellSize,
      };
    }

    hitTest(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const col = Math.floor((x - this.boardX) / this.cellSize);
      const row = Math.floor((y - this.boardY) / this.cellSize);
      if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;
      return { r: row, c: col };
    }

    syncPalette(palette) {
      if (palette) {
        this.targetPalette = { primary: palette.primary, secondary: palette.secondary };
      }
    }

    setGlass(enabled) {
      this.glassTheme = !!enabled;
    }

    spawnColorWave(x, y, radius) {
      this.colorWaves.push({
        x,
        y,
        radius,
        life: 1,
        color: this.palette.primary,
        color2: this.palette.secondary,
      });
    }

    triggerWow() {
      const cx = this.width * 0.5;
      const cy = this.height * 0.5;
      this.spawnColorWave(cx, cy, this.boardSize * 0.72);
      this.spawnColorWave(cx, cy, this.boardSize * 0.46);
      this.boardFlash = 1;
    }

    onTileRotated(rotInfo) {
      const anim = this.tileAnims.get(rotInfo.id);
      if (anim) {
        anim.targetAngle += rotInfo.dir * (Math.PI / 2);
        anim.flash = 0.65;
      }
    }

    onTilesMutated(cellIndices, grid, color) {
      for (const idx of cellIndices) {
        const t = grid[idx];
        if (!t) continue;
        const anim = this.tileAnims.get(t.id);
        if (anim) anim.flash = 0.65;
      }
    }

    onLoopResolved(res, game) {
      const { clearedCells, cyclePaths, gained, tags, respawnIndices } = res;
      const has = (key) => (game && typeof game.hasFeature === 'function' ? game.hasFeature(key) : true);

      for (const t of clearedCells) {
        this.tileAnims.delete(t.id);
        if (has('motes') && this.motes.length < 24) {
          const { x, y } = this.cellCenter(t.r, t.c);
          this.motes.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 90,
            vy: -60 - Math.random() * 80,
            tx: this.width * 0.5 + (Math.random() - 0.5) * 40,
            ty: -18,
            life: 1.0,
            color: t.gold ? '#a16207' : this.palette.secondary,
          });
        }
      }

      // Stagger the entrance of every fresh tile so the new matrix blooms in
      // behind the fading loop trace instead of snapping into place.
      const respawn = respawnIndices || clearedCells.map((t) => idxOf(t.r, t.c));
      let spawnOrder = 0;
      for (const idx of respawn) {
        const tile = game && game.grid ? game.grid[idx] : null;
        if (!tile) continue;
        const angle = (tile.rot || 0) * (Math.PI / 2);
        const spin = (spawnOrder % 2 === 0 ? -1 : 1) * 0.55;
        this.tileAnims.set(tile.id, {
          angle,
          targetAngle: angle,
          scale: 0,
          flash: 0,
          alpha: 0,
          spawnDelay: 0.26 + spawnOrder * 0.024,
          spawnElapsed: 0,
          spawnDur: 0.34,
          spawnFrom: 0.52,
          spawnSpin: spin,
          extraRot: spin,
        });
        spawnOrder++;
      }

      if (clearedCells.length > 0) {
        let cx = 0;
        let cy = 0;
        for (const t of clearedCells) {
          const p = this.cellCenter(t.r, t.c);
          cx += p.x;
          cy += p.y;
        }
        cx /= clearedCells.length;
        cy /= clearedCells.length;

        const c1 = this.palette.primary;
        const c2 = this.palette.secondary;
        const colors = [
          c1,
          c2,
          lerpHex(c1, '#f59e0b', 0.68),
          lerpHex(c2, '#22d3ee', 0.58),
        ];

        this.loopHighlights.push({
          cells: clearedCells.map((t) => ({ ...t })),
          paths: (cyclePaths || []).map((p) => p.slice()),
          centroid: { x: cx, y: cy },
          label: `${clearedCells.length}-CELL LOOP`,
          life: 1,
          duration: 0.68,
          color: c1,
          color2: c2,
          colors,
          chromatic: has('burst'),
          speedLayers: has('pulse'),
          afterimage: has('ghost'),
        });

        if (has('popups')) {
          this.popups.push({
            x: cx,
            y: cy,
            text: `+${gained}`,
            sub: tags && tags.length > 0 ? tags[0] : '',
            life: 1.0,
            color: tags.includes('SUPERNOVA!')
              ? '#b91c1c'
              : tags.some((x) => x.includes('GOLD'))
              ? '#a16207'
              : c1,
          });
        }
      }
    }

    spawnBurst(x, y, color, count, speed) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.3 + Math.random() * 0.7) * speed;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 1.6 + Math.random() * 2.4,
          life: 1.0,
          decay: 1.4 + Math.random() * 1.1,
          color,
        });
      }
    }

    update(dt, game) {
      this.time += dt;

      // Smoothly morph the palette between epochs
      const morph = 1 - Math.exp(-2.4 * dt);
      this.palette = {
        primary: lerpHex(this.palette.primary, this.targetPalette.primary, morph),
        secondary: lerpHex(this.palette.secondary, this.targetPalette.secondary, morph),
      };
      this.boardFlash = Math.max(0, this.boardFlash - dt * 1.7);

      const aliveIds = new Set();

      for (const t of game.grid) {
        if (!t) continue;
        aliveIds.add(t.id);
        let anim = this.tileAnims.get(t.id);
        if (!anim) {
          const baseAngle = (t.rot || 0) * (Math.PI / 2);
          const spin = ((t.r + t.c) % 2 === 0 ? -1 : 1) * 0.35;
          anim = {
            angle: baseAngle,
            targetAngle: baseAngle,
            scale: 0,
            flash: 0,
            alpha: 0,
            spawnDelay: Math.min(0.28, (t.r + t.c) * 0.018),
            spawnElapsed: 0,
            spawnDur: 0.3,
            spawnFrom: 0.55,
            spawnSpin: spin,
            extraRot: spin,
          };
          this.tileAnims.set(t.id, anim);
        }
        const spring = 1 - Math.exp(-34 * dt);
        anim.angle = lerp(anim.angle, anim.targetAngle, spring);
        anim.flash = Math.max(0, anim.flash - dt * 3.6);

        if (anim.spawnDur > 0) {
          if (anim.spawnDelay > 0) {
            anim.spawnDelay = Math.max(0, anim.spawnDelay - dt);
            anim.alpha = 0;
            anim.scale = 0;
            anim.extraRot = anim.spawnSpin || 0;
          } else {
            anim.spawnElapsed = (anim.spawnElapsed || 0) + dt;
            const st = Math.min(1, anim.spawnElapsed / anim.spawnDur);
            const ease = 1 - Math.pow(1 - st, 3);
            anim.scale = lerp(anim.spawnFrom || 0.55, 1, ease);
            anim.alpha = Math.min(1, st * 1.35);
            anim.extraRot = (anim.spawnSpin || 0) * (1 - ease);
            if (st >= 1) {
              anim.spawnDur = 0;
              anim.scale = 1;
              anim.alpha = 1;
              anim.extraRot = 0;
            }
          }
        } else {
          anim.scale = lerp(anim.scale, 1.0, 1 - Math.exp(-26 * dt));
          anim.alpha = anim.alpha === undefined ? 1 : anim.alpha;
          if (anim.extraRot) anim.extraRot = 0;
        }
      }

      // Clean stale anims
      for (const id of this.tileAnims.keys()) {
        if (!aliveIds.has(id)) this.tileAnims.delete(id);
      }

      // Update cleared ghosts
      for (let i = this.clearedGhosts.length - 1; i >= 0; i--) {
        const g = this.clearedGhosts[i];
        g.life -= dt * 3.1;
        if (g.life <= 0) this.clearedGhosts.splice(i, 1);
      }

      // Update pulses
      for (let i = this.pulses.length - 1; i >= 0; i--) {
        const p = this.pulses[i];
        p.progress += dt * p.speed;
        if (p.progress >= 1) this.pulses.splice(i, 1);
      }

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
        pt.life -= dt * pt.decay;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      // Update milestone motes
      for (let i = this.motes.length - 1; i >= 0; i--) {
        const m = this.motes[i];
        m.life -= dt * 1.45;
        const pull = 1 - Math.exp(-6 * dt);
        m.x = lerp(m.x, m.tx, pull);
        m.y = lerp(m.y, m.ty, pull);
        if (m.life <= 0) this.motes.splice(i, 1);
      }

      // Update colour waves
      for (let i = this.colorWaves.length - 1; i >= 0; i--) {
        const w = this.colorWaves[i];
        w.life -= dt * 1.45;
        if (w.life <= 0) this.colorWaves.splice(i, 1);
      }

      // Update loop-creation highlights
      for (let i = this.loopHighlights.length - 1; i >= 0; i--) {
        const h = this.loopHighlights[i];
        h.life -= dt / (h.duration || 0.58);
        if (h.life <= 0) this.loopHighlights.splice(i, 1);
      }

      // Update popups
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.y -= dt * 34;
        pop.life -= dt * 1.05;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
    }

    render(game) {
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.clearRect(0, 0, this.width, this.height);

      const analysis = game.boardAnalysis;
      const toroidal = game.isToroidalActive();
      const glass = this.glassTheme;

      // 1. Board container (flat light, or translucent glass once unlocked)
      this.drawRoundedRect(ctx, this.boardX - 6, this.boardY - 6, this.boardSize + 12, this.boardSize + 12, 16);
      ctx.fillStyle = glass ? 'rgba(255, 255, 255, 0.55)' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = toroidal
        ? rgba(this.palette.secondary, 0.55)
        : glass
        ? 'rgba(255, 255, 255, 0.85)'
        : '#dfe3e8';
      ctx.stroke();

      if (glass) {
        const sheen = ctx.createLinearGradient(this.boardX, this.boardY, this.boardX, this.boardY + this.boardSize);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.4)');
        sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.05)');
        sheen.addColorStop(1, rgba(this.palette.primary, 0.06));
        this.drawRoundedRect(ctx, this.boardX - 6, this.boardY - 6, this.boardSize + 12, this.boardSize + 12, 16);
        ctx.fillStyle = sheen;
        ctx.fill();
      }

      // 2. Toroidal Edge Portal markers (Epoch 5+)
      if (toroidal) {
        this.drawPortalMarkers(ctx);
      }

      // 3. Temporal Echo ghost cells (Epoch 4+)
      if (game.echoes && game.echoes.length > 0) {
        this.drawEchoes(ctx, game.echoes);
      }

      // Determine hovered tile and entangled partner for subtle highlight
      let hoverTile = null;
      if (this.hoverCell) {
        hoverTile = game.grid[idxOf(this.hoverCell.r, this.hoverCell.c)];
      }

      // 4. Cell slots
      const slotGap = Math.max(4, this.cellSize * 0.08);
      const slotRadius = Math.max(6, this.cellSize * 0.14);

      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const idx = idxOf(r, c);
          const tile = game.grid[idx];
          const x = this.boardX + c * this.cellSize + slotGap * 0.5;
          const y = this.boardY + r * this.cellSize + slotGap * 0.5;
          const s = this.cellSize - slotGap;

          const isLocked = tile && tile.shape === 'LOCKED';
          const isHovered = !isLocked && this.hoverCell && this.hoverCell.r === r && this.hoverCell.c === c;
          const isTwinHovered =
            !isLocked && hoverTile && hoverTile.entangledId && tile && tile.id === hoverTile.entangledId;

          this.drawRoundedRect(ctx, x, y, s, s, slotRadius);
          if (isLocked) {
            ctx.fillStyle = glass ? 'rgba(236, 238, 241, 0.5)' : '#eceef1';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = glass ? 'rgba(203, 213, 225, 0.75)' : '#d3d8de';
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
            this.drawLockGlyph(ctx, x + s / 2, y + s / 2, s);
          } else if (isHovered || isTwinHovered) {
            ctx.fillStyle = isTwinHovered ? 'rgba(109, 40, 217, 0.08)' : rgba(this.palette.primary, 0.1);
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = isTwinHovered ? 'rgba(109, 40, 217, 0.4)' : rgba(this.palette.primary, 0.45);
            ctx.stroke();
          } else {
            ctx.fillStyle = glass ? 'rgba(241, 243, 245, 0.52)' : '#f1f3f5';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = glass ? 'rgba(255, 255, 255, 0.7)' : '#e6e9ec';
            ctx.stroke();
          }
        }
      }

      // 5. Entanglement threads (Epoch 2+)
      this.drawEntanglementThreads(ctx, game.grid);

      // 6. Active Tiles
      for (let i = 0; i < game.grid.length; i++) {
        const tile = game.grid[i];
        if (!tile || tile.shape === 'LOCKED') continue;
        const anim = this.tileAnims.get(tile.id) || {
          angle: tile.rot * (Math.PI / 2),
          scale: 1,
          flash: 0,
        };
        const compId = analysis.compId[i];
        const compSize = compId >= 0 ? analysis.compSizes[compId] : 1;
        this.drawTile(ctx, tile, anim, compSize);
      }

      // 7. Starter first-move beacon (only before first move)
      if (game.moves === 0 && game.loopsClosed === 0 && game.beacon) {
        const { x, y } = this.cellCenter(game.beacon.r, game.beacon.c);
        const pulse = (Math.sin(this.time * 4.2) + 1) * 0.5;
        ctx.beginPath();
        ctx.arc(x, y, this.cellSize * (0.28 + pulse * 0.09), 0, Math.PI * 2);
        ctx.strokeStyle = rgba(this.palette.primary, 0.45 + pulse * 0.35);
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // 8. Cleared ghosts (imploding loops)
      for (const g of this.clearedGhosts) {
        const { x, y } = this.cellCenter(g.r, g.c);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(0.6 + g.life * 0.45, 0.6 + g.life * 0.45);
        ctx.rotate(g.angle);
        ctx.globalAlpha = Math.max(0, g.life);
        const strokeColor = g.gold ? '#a16207' : '#1a1d21';
        this.drawConduitGeometry(ctx, g.shape, this.cellSize, strokeColor, 1.3);
        ctx.restore();
      }

      // 8b. Loop creation highlight (shows the closed loop before the new tiles settle)
      for (const h of this.loopHighlights) {
        this.drawLoopHighlight(ctx, h);
      }

      // 9. Loop light pulses
      for (const p of this.pulses) {
        this.drawLoopPulse(ctx, p);
      }

      // 9b. Colour morph flash & expanding wow rings
      if (this.boardFlash > 0.001) {
        this.drawRoundedRect(ctx, this.boardX, this.boardY, this.boardSize, this.boardSize, 12);
        const grad = ctx.createLinearGradient(
          this.boardX,
          this.boardY,
          this.boardX + this.boardSize,
          this.boardY + this.boardSize
        );
        grad.addColorStop(0, rgba(this.palette.primary, 0.1 * this.boardFlash));
        grad.addColorStop(1, rgba(this.palette.secondary, 0.1 * this.boardFlash));
        ctx.fillStyle = grad;
        ctx.fill();
      }
      for (const w of this.colorWaves) {
        this.drawColorWave(ctx, w);
      }

      // 10. Particles & Milestone motes
      for (const pt of this.particles) {
        ctx.globalAlpha = Math.max(0, pt.life);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const m of this.motes) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, m.life);
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11. Floating Score Popups
      for (const pop of this.popups) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, pop.life * 1.4);
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(this.cellSize * 0.28)}px ${getComputedStyle(document.body).fontFamily}`;
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        if (pop.sub) {
          ctx.font = `600 ${Math.round(this.cellSize * 0.145)}px monospace`;
          ctx.fillStyle = '#3f4650';
          ctx.fillText(pop.sub, pop.x, pop.y + this.cellSize * 0.2);
        }
        ctx.restore();
      }

      ctx.restore();
    }

    drawPortalMarkers(ctx) {
      const pulse = 0.35 + 0.25 * Math.sin(this.time * 2.8);
      ctx.save();
      ctx.strokeStyle = rgba(this.palette.secondary, pulse);
      ctx.lineWidth = 2;

      for (let i = 0; i < GRID_SIZE; i++) {
        const cx = this.boardX + (i + 0.5) * this.cellSize;
        const cy = this.boardY + (i + 0.5) * this.cellSize;
        const tick = 5;
        // Top & Bottom border ticks
        ctx.beginPath();
        ctx.moveTo(cx - tick, this.boardY - 4);
        ctx.lineTo(cx + tick, this.boardY - 4);
        ctx.moveTo(cx - tick, this.boardY + this.boardSize + 4);
        ctx.lineTo(cx + tick, this.boardY + this.boardSize + 4);
        // Left & Right border ticks
        ctx.moveTo(this.boardX - 4, cy - tick);
        ctx.lineTo(this.boardX - 4, cy + tick);
        ctx.moveTo(this.boardX + this.boardSize + 4, cy - tick);
        ctx.lineTo(this.boardX + this.boardSize + 4, cy + tick);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawEchoes(ctx, echoes) {
      const gap = Math.max(4, this.cellSize * 0.08);
      const rad = Math.max(6, this.cellSize * 0.14);
      ctx.save();
      for (const e of echoes) {
        const alpha = Math.min(0.4, e.ttl * 0.1);
        ctx.strokeStyle = rgba(this.palette.primary, alpha);
        ctx.fillStyle = rgba(this.palette.primary, alpha * 0.16);
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.4;
        for (const idx of e.cells) {
          const r = Math.floor(idx / GRID_SIZE);
          const c = idx % GRID_SIZE;
          const x = this.boardX + c * this.cellSize + gap * 0.5;
          const y = this.boardY + r * this.cellSize + gap * 0.5;
          const s = this.cellSize - gap;
          this.drawRoundedRect(ctx, x + 2, y + 2, s - 4, s - 4, rad - 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawEntanglementThreads(ctx, grid) {
      const drawn = new Set();
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = -this.time * 18;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.32)';

      for (const t of grid) {
        if (!t || !t.entangledId) continue;
        const key = Math.min(t.id, t.entangledId) + ':' + Math.max(t.id, t.entangledId);
        if (drawn.has(key)) continue;
        drawn.add(key);

        const twin = grid.find((o) => o && o.id === t.entangledId);
        if (!twin) continue;
        const p1 = this.cellCenter(t.r, t.c);
        const p2 = this.cellCenter(twin.r, twin.c);

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        const mx = (p1.x + p2.x) * 0.5 + (p2.y - p1.y) * 0.08;
        const my = (p1.y + p2.y) * 0.5 - (p2.x - p1.x) * 0.08;
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawTile(ctx, tile, anim, compSize) {
      const alpha = anim.alpha === undefined ? 1 : anim.alpha;
      if (alpha <= 0.005) return;

      const { x, y } = this.cellCenter(tile.r, tile.c);
      const displayAngle = anim.angle + (anim.extraRot || 0);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.scale(anim.scale, anim.scale);

      if (tile.shape === 'SINGULARITY') {
        this.drawSingularity(ctx);
        ctx.restore();
        return;
      }

      ctx.rotate(displayAngle);

      const connected = compSize >= 2;
      let strokeColor = '#aab1ba';
      if (tile.gold) {
        strokeColor = connected ? '#a16207' : '#c2a878';
      } else if (connected) {
        strokeColor = this.palette.primary;
      }

      this.drawConduitGeometry(ctx, tile.shape, this.cellSize, strokeColor, 1);

      // Center hub accent for special tile traits
      if (tile.gold) {
        ctx.fillStyle = '#a16207';
        ctx.beginPath();
        ctx.arc(0, 0, this.cellSize * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
      if (tile.entangledId) {
        ctx.strokeStyle = '#6d28d9';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, this.cellSize * 0.125, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (tile.morpher) {
        // Rotating diamond glyph indicating Phase Morpher
        ctx.save();
        ctx.rotate(-displayAngle + this.time * 0.9);
        const r = this.cellSize * 0.11;
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      if (tile.catalyst) {
        // Glowing prism star
        ctx.save();
        ctx.rotate(-displayAngle - this.time * 0.8);
        const r = this.cellSize * 0.12;
        ctx.fillStyle = '#9f1239';
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.85, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.85, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    drawConduitGeometry(ctx, shape, cellSize, color, widthMult = 1) {
      const half = cellSize * 0.5;
      const lw = Math.max(4, cellSize * 0.115 * widthMult);

      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      if (shape === 'CURVE') {
        // Base ports: N (0, -half) -> E (half, 0)
        // Smooth quarter-circle arc centered at top-right corner (+half, -half)
        ctx.arc(half, -half, half, Math.PI, Math.PI * 0.5, true);
      } else if (shape === 'STRAIGHT') {
        ctx.moveTo(0, -half);
        ctx.lineTo(0, half);
      } else if (shape === 'TEE') {
        // Base ports: N, E, W
        ctx.moveTo(-half, 0);
        ctx.lineTo(half, 0);
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -half);
      } else if (shape === 'CROSS') {
        ctx.moveTo(0, -half);
        ctx.lineTo(0, half);
        ctx.moveTo(-half, 0);
        ctx.lineTo(half, 0);
      }
      ctx.stroke();

      // Subtle inner core highlight filament
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = Math.max(1.2, lw * 0.24);
      ctx.stroke();
    }

    drawSingularity(ctx) {
      const r = this.cellSize * 0.23;
      const pulse = 1 + 0.08 * Math.sin(this.time * 3.5);

      // Outer accretion aura (subtle)
      const grad = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 1.6);
      grad.addColorStop(0, 'rgba(185, 28, 28, 0.14)');
      grad.addColorStop(1, 'rgba(185, 28, 28, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting ring
      ctx.save();
      ctx.rotate(this.time * 1.2);
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.22 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Dark event horizon core
      ctx.fillStyle = '#14171b';
      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    drawLoopPulse(ctx, pulse) {
      const path = pulse.path;
      const totalSegs = path.length;
      const pos = pulse.progress * totalSegs;
      const segIdx = Math.min(totalSegs - 1, Math.floor(pos));
      const frac = pos - segIdx;
      const u = path[segIdx];
      const v = path[(segIdx + 1) % totalSegs];

      const pu = this.cellCenter(Math.floor(u / GRID_SIZE), u % GRID_SIZE);
      const pv = this.cellCenter(Math.floor(v / GRID_SIZE), v % GRID_SIZE);

      // Avoid giant straight line jump across screen on toroidal portal edge
      if (Math.abs(pu.x - pv.x) > this.cellSize * 1.5 || Math.abs(pu.y - pv.y) > this.cellSize * 1.5) {
        return;
      }

      const x = lerp(pu.x, pv.x, frac);
      const y = lerp(pu.y, pv.y, frac);

      ctx.save();
      ctx.fillStyle = '#14171b';
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    sampleLoopColor(colors, t) {
      if (!colors || colors.length === 0) return this.palette.primary;
      if (colors.length === 1) return colors[0];
      const wrapped = ((t % 1) + 1) % 1;
      const scaled = wrapped * (colors.length - 1);
      const i = Math.floor(scaled);
      if (i >= colors.length - 1) return colors[colors.length - 1];
      return lerpHex(colors[i], colors[i + 1], scaled - i);
    }

    loopCyclePoint(path, u) {
      const n = path.length;
      if (n < 2) return null;
      const wrapped = ((u % 1) + 1) % 1;
      const scaled = wrapped * n;
      const i = Math.floor(scaled) % n;
      const frac = scaled - Math.floor(scaled);
      const a = path[i];
      const b = path[(i + 1) % n];
      const pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
      const pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
      const jumpLimit = this.cellSize * 1.5;
      if (Math.abs(pa.x - pb.x) > jumpLimit || Math.abs(pa.y - pb.y) > jumpLimit) return null;
      return { x: lerp(pa.x, pb.x, frac), y: lerp(pa.y, pb.y, frac) };
    }

    strokeLoopSegment(ctx, pa, pb, color, width, alpha) {
      if (alpha <= 0.001) return;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = width;
      ctx.stroke();
    }

    drawLoopTracer(ctx, path, u, color, size, glow, jumpLimit) {
      const n = path.length;
      const samples = 9;
      const tail = 0.36;
      const headColor = lerpHex(color, '#ffffff', 0.08);
      let prev = null;

      for (let k = samples - 1; k >= 0; k--) {
        const trail = 1 - k / (samples - 1);
        const p = this.loopCyclePoint(path, u - (k / (samples - 1)) * (tail / n));
        if (!p) {
          prev = null;
          continue;
        }

        if (prev && Math.abs(p.x - prev.x) <= jumpLimit && Math.abs(p.y - prev.y) <= jumpLimit) {
          this.strokeLoopSegment(
            ctx,
            prev,
            p,
            color,
            Math.max(1.2, this.cellSize * 0.1 * size * (0.3 + trail * 0.7)),
            0.26 * glow * trail
          );
        }

        const taper = 0.38 + trail * 0.62;
        ctx.beginPath();
        ctx.arc(p.x, p.y, this.cellSize * 0.145 * size * taper, 0, Math.PI * 2);
        ctx.fillStyle = rgba(color, 0.15 * glow * (0.35 + trail * 0.65));
        ctx.fill();

        if (k <= 4) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, this.cellSize * 0.056 * size * taper, 0, Math.PI * 2);
          ctx.fillStyle = rgba(headColor, (0.58 + trail * 0.38) * glow);
          ctx.fill();
        }
        prev = p;
      }
    }

    drawLoopHighlight(ctx, h) {
      const duration = h.duration || 0.68;
      const elapsed = (1 - h.life) * duration;
      const age = 1 - h.life;
      const fadeIn = Math.min(1, age / 0.07);
      const fadeOut = Math.min(1, h.life / 0.22);
      const glow = Math.max(0, Math.min(fadeIn, fadeOut));
      if (glow <= 0) return;

      const pop = 1 + 0.025 * Math.sin(Math.min(1, age / 0.22) * Math.PI);
      const jumpLimit = this.cellSize * 1.5;
      const colors =
        h.colors && h.colors.length
          ? h.colors
          : [h.color || this.palette.primary, h.color2 || this.palette.secondary];
      const paths = (h.paths || []).filter((p) => p && p.length >= 2);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Loop Afterimage: a thin, slightly displaced echo of the loop trace.
      if (h.afterimage) {
        const after = Math.min(1, h.life / 0.5) * fadeIn;
        if (after > 0.01) {
          const off = this.cellSize * 0.045 * (0.5 + age);
          ctx.save();
          ctx.translate(off, off * 0.6);
          for (const path of paths) {
            const count = path.length;
            for (let i = 0; i < count; i++) {
              const a = path[i];
              const b = path[(i + 1) % count];
              const pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
              const pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
              if (Math.abs(pa.x - pb.x) > jumpLimit || Math.abs(pa.y - pb.y) > jumpLimit) continue;
              const color = this.sampleLoopColor(colors, i / count);
              this.strokeLoopSegment(ctx, pa, pb, color, Math.max(1.2, this.cellSize * 0.028), 0.24 * after);
            }
          }
          ctx.restore();
        }
      }

      // Multi-colour traversal ribbon: every edge gets its own hue and halo.
      for (const path of paths) {
        const count = path.length;
        for (let i = 0; i < count; i++) {
          const a = path[i];
          const b = path[(i + 1) % count];
          const pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
          const pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
          if (Math.abs(pa.x - pb.x) > jumpLimit || Math.abs(pa.y - pb.y) > jumpLimit) continue;
          const color = this.sampleLoopColor(colors, i / count);
          this.strokeLoopSegment(ctx, pa, pb, color, this.cellSize * 0.34 * pop, 0.13 * glow);
          this.strokeLoopSegment(ctx, pa, pb, color, this.cellSize * 0.16 * pop, 0.4 * glow);
          this.strokeLoopSegment(
            ctx,
            pa,
            pb,
            lerpHex(color, '#ffffff', 0.2),
            Math.max(1.5, this.cellSize * 0.058 * pop),
            0.94 * glow
          );
        }
      }

      // The old conduits stay crisp, tinted along the loop's colour ramp.
      for (let i = 0; i < h.cells.length; i++) {
        const t = h.cells[i];
        const { x, y } = this.cellCenter(t.r, t.c);
        const color = t.gold ? '#b45309' : this.sampleLoopColor(colors, i / Math.max(1, h.cells.length));
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((t.rot || 0) * (Math.PI / 2));
        ctx.globalAlpha = glow;
        this.drawConduitGeometry(ctx, t.shape, this.cellSize, color, 1.05);
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Tracers at different speeds and hues travel the loop at once.
      const specs = [
        { speed: 0.95, offset: 0.05, size: 1.0, color: 0 },
        { speed: 1.55, offset: 0.37, size: 0.84, color: 1 },
        { speed: 2.2, offset: 0.69, size: 0.72, color: 2 },
      ];
      if (h.chromatic) {
        specs.push({ speed: 1.85, offset: 0.82, size: 0.66, color: 3 });
      }
      if (h.speedLayers) {
        specs.push(
          { speed: 2.95, offset: 0.22, size: 0.6, color: 1 },
          { speed: 1.25, offset: 0.56, size: 0.68, color: 0 }
        );
      }

      for (const path of paths) {
        for (const spec of specs) {
          const color = colors[spec.color % colors.length];
          const u = elapsed * spec.speed + spec.offset;
          this.drawLoopTracer(ctx, path, u, color, spec.size, glow, jumpLimit);
        }
      }

      // Quiet size label just above the loop's top row.
      if (h.centroid && h.life > 0.1) {
        let topY = h.centroid.y;
        for (const t of h.cells) {
          const p = this.cellCenter(t.r, t.c);
          if (p.y < topY) topY = p.y;
        }
        const labelY = Math.max(this.boardY + this.cellSize * 0.38, topY - this.cellSize * 0.7);
        ctx.globalAlpha = glow * 0.88;
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.max(9, Math.round(this.cellSize * 0.19))}px monospace`;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(h.label, h.centroid.x, labelY);
      }

      ctx.restore();
    }

    drawColorWave(ctx, w) {
      const t = 1 - Math.max(0, w.life);
      const ease = 1 - Math.pow(1 - t, 2);
      const baseR = Math.max(this.cellSize * 0.6, w.radius);
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const rt = Math.max(0, Math.min(1, ease - i * 0.12));
        if (rt <= 0) continue;
        const alpha = Math.max(0, w.life) * (0.42 - i * 0.1);
        ctx.beginPath();
        ctx.arc(w.x, w.y, baseR * rt, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(i % 2 === 0 ? w.color : w.color2, alpha);
        ctx.lineWidth = Math.max(1.5, this.cellSize * 0.06 * (1 - rt * 0.6));
        ctx.stroke();
      }
      ctx.restore();
    }

    drawLockGlyph(ctx, cx, cy, size) {
      const w = size * 0.2;
      const h = size * 0.16;
      ctx.save();
      ctx.strokeStyle = '#aab1ba';
      ctx.fillStyle = '#aab1ba';
      ctx.lineWidth = Math.max(1.2, size * 0.022);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy - h * 0.5, w * 0.36, Math.PI, 0);
      ctx.stroke();
      this.drawRoundedRect(ctx, cx - w / 2, cy - h * 0.05, w, h, Math.min(w * 0.22, h * 0.3));
      ctx.fill();
      ctx.restore();
    }

    drawRoundedRect(ctx, x, y, w, h, r) {
      const rr = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }
  }

  root.AeonRenderer = AeonRenderer;
})(window);
