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
      this.constellationBlooms = [];
      this.glassTheme = false;

      this.hoverCell = null; // { r, c }
      this.touchCell = null; // single-tile touch feedback
      this.touchPulse = 0;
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
      const { clearedCells, cyclePaths, respawnIndices } = res;
      const has = (key) => (game && typeof game.hasFeature === 'function' ? game.hasFeature(key) : true);

      let cx = 0;
      let cy = 0;
      if (clearedCells.length > 0) {
        for (const t of clearedCells) {
          this.tileAnims.delete(t.id);
          const p = this.cellCenter(t.r, t.c);
          cx += p.x;
          cy += p.y;
        }
        cx /= clearedCells.length;
        cy /= clearedCells.length;
      }

      // New tiles phase in radially from the loop centroid, with no spin and a
      // tight stagger so the board settles inside the same fast beat as the snap.
      const respawn = respawnIndices || clearedCells.map((t) => idxOf(t.r, t.c));
      const ordered = [];
      for (const idx of respawn) {
        const tile = game && game.grid ? game.grid[idx] : null;
        if (!tile) continue;
        const p = this.cellCenter(tile.r, tile.c);
        ordered.push({ tile, d: (p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy) });
      }
      ordered.sort((a, b) => a.d - b.d);
      const total = ordered.length;
      for (let i = 0; i < total; i++) {
        const tile = ordered[i].tile;
        const angle = (tile.rot || 0) * (Math.PI / 2);
        const delay = 0.10 + (total > 1 ? (i / (total - 1)) * 0.12 : 0);
        this.tileAnims.set(tile.id, {
          angle,
          targetAngle: angle,
          scale: 0,
          flash: 0,
          alpha: 0,
          spawnDelay: delay,
          spawnElapsed: 0,
          spawnDur: 0.18,
          spawnFrom: 0.72,
          spawnSpin: 0,
          extraRot: 0,
        });
      }

      if (clearedCells.length > 0) {
        const c1 = this.palette.primary;
        const c2 = this.palette.secondary;
        const loopTags = res.tags || [];
        const isGold = loopTags.some((t) => t.includes('GOLD'));
        const isSupernova = loopTags.some((t) => t.includes('SUPERNOVA'));
        const colors = isGold
          ? ['#b45309', '#d97706', '#f59e0b', '#fbbf24']
          : isSupernova
          ? ['#b91c1c', '#e11d48', '#be123c', '#fb7185']
          : [c1, c2, lerpHex(c1, '#f59e0b', 0.68), lerpHex(c2, '#22d3ee', 0.58)];

        const jumpLimit = this.cellSize * 1.5;
        let wrapX = false;
        let wrapY = false;
        for (const path of cyclePaths || []) {
          const count = path.length;
          for (let i = 0; i < count; i++) {
            const a = path[i];
            const b = path[(i + 1) % count];
            const pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
            const pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
            if (Math.abs(pa.x - pb.x) > jumpLimit) wrapX = true;
            if (Math.abs(pa.y - pb.y) > jumpLimit) wrapY = true;
          }
        }

        this.loopHighlights.push({
          cells: clearedCells.map((t) => ({ ...t })),
          paths: (cyclePaths || []).map((p) => p.slice()),
          centroid: { x: cx, y: cy },
          life: 1,
          duration: has('pulse') ? 0.40 : 0.46,
          color: c1,
          color2: c2,
          colors,
          chromatic: has('burst'),
          speedLayers: has('pulse'),
          afterimage: has('ghost'),
          gold: isGold,
          supernova: isSupernova,
          multi: (cyclePaths || []).length > 1,
          portalX: wrapX,
          portalY: wrapY,
          perimeter: wrapX && wrapY,
        });

        if (res.constellationBloom) {
          const b = res.constellationBloom;
          const p = this.cellCenter(b.r, b.c);
          this.constellationBlooms.push({
            x: p.x,
            y: p.y,
            life: 1,
            color: c1,
            color2: c2,
            bonus: b.bonus,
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
      if (this.touchPulse > 0) {
        this.touchPulse = Math.max(0, this.touchPulse - dt * 4.5);
        if (this.touchPulse <= 0) this.touchCell = null;
      }

      const aliveIds = new Set();

      for (const t of game.grid) {
        if (!t) continue;
        aliveIds.add(t.id);
        let anim = this.tileAnims.get(t.id);
        if (!anim) {
          const baseAngle = (t.rot || 0) * (Math.PI / 2);
          anim = {
            angle: baseAngle,
            targetAngle: baseAngle,
            scale: 0,
            flash: 0,
            alpha: 0,
            spawnDelay: Math.min(0.14, (t.r + t.c) * 0.008),
            spawnElapsed: 0,
            spawnDur: 0.2,
            spawnFrom: 0.78,
            spawnSpin: 0,
            extraRot: 0,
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
        h.life -= dt / (h.duration || 0.46);
        if (h.life <= 0) this.loopHighlights.splice(i, 1);
      }

      // Update constellation blooms
      for (let i = this.constellationBlooms.length - 1; i >= 0; i--) {
        const b = this.constellationBlooms[i];
        b.life -= dt * 2.2;
        if (b.life <= 0) this.constellationBlooms.splice(i, 1);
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

      // 2. Seam markers: paired opposite edges hint at wrapped loops
      this.drawPortalMarkers(ctx, toroidal);
      this.drawSeamSpark(ctx);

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

      // 6b. Constellation stars and the hover/touch seam whisper
      this.drawConstellations(ctx, game);
      this.drawFlowWhisper(ctx, game);
      this.drawTouchHalo(ctx);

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

      // 8b. Fast Continuum Snap loop animation
      for (const h of this.loopHighlights) {
        this.drawLoopHighlight(ctx, h);
      }

      // 8c. Aeon Constellation bloom
      this.drawConstellationBlooms(ctx);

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

    drawPortalMarkers(ctx, toroidal) {
      const active = !!toroidal;
      const alpha = active ? 0.58 : 0.16;
      const pulse = active ? 0.72 + 0.28 * Math.sin(this.time * 2.8) : 1;
      const tick = Math.max(4, this.cellSize * 0.075);
      ctx.save();
      ctx.lineWidth = active ? 2 : 1.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < GRID_SIZE; i++) {
        const cx = this.boardX + (i + 0.5) * this.cellSize;
        const cy = this.boardY + (i + 0.5) * this.cellSize;
        const seamColor = i % 2 === 0 ? this.palette.primary : this.palette.secondary;
        ctx.strokeStyle = rgba(seamColor, alpha * pulse);
        ctx.beginPath();
        ctx.moveTo(cx - tick, this.boardY - 5);
        ctx.lineTo(cx + tick, this.boardY - 5);
        ctx.moveTo(cx - tick, this.boardY + this.boardSize + 5);
        ctx.lineTo(cx + tick, this.boardY + this.boardSize + 5);
        ctx.moveTo(this.boardX - 5, cy - tick);
        ctx.lineTo(this.boardX - 5, cy + tick);
        ctx.moveTo(this.boardX + this.boardSize + 5, cy - tick);
        ctx.lineTo(this.boardX + this.boardSize + 5, cy + tick);
        ctx.stroke();
        if (active) {
          ctx.beginPath();
          ctx.moveTo(cx - tick * 0.45, this.boardY - 5);
          ctx.lineTo(cx, this.boardY + 1);
          ctx.lineTo(cx + tick * 0.45, this.boardY - 5);
          ctx.moveTo(cx - tick * 0.45, this.boardY + this.boardSize + 5);
          ctx.lineTo(cx, this.boardY + this.boardSize - 1);
          ctx.lineTo(cx + tick * 0.45, this.boardY + this.boardSize + 5);
          ctx.moveTo(this.boardX - 5, cy - tick * 0.45);
          ctx.lineTo(this.boardX + 1, cy);
          ctx.lineTo(this.boardX - 5, cy + tick * 0.45);
          ctx.moveTo(this.boardX + this.boardSize + 5, cy - tick * 0.45);
          ctx.lineTo(this.boardX + this.boardSize - 1, cy);
          ctx.lineTo(this.boardX + this.boardSize + 5, cy + tick * 0.45);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawSeamSpark(ctx) {
      const cycle = (this.time % 11) / 11;
      if (cycle > 0.26) return;
      const t = cycle / 0.26;
      const ease = t * t * (3 - 2 * t);
      const x0 = this.boardX;
      const y0 = this.boardY;
      const s = this.boardSize;
      const d = ease * s * 4;
      let x;
      let y;
      let px;
      let py;
      if (d < s) {
        x = x0 + d;
        y = y0;
        px = x - s * 0.04;
        py = y;
      } else if (d < s * 2) {
        x = x0 + s;
        y = y0 + (d - s);
        px = x;
        py = y - s * 0.04;
      } else if (d < s * 3) {
        x = x0 + s - (d - s * 2);
        y = y0 + s;
        px = x + s * 0.04;
        py = y;
      } else {
        x = x0;
        y = y0 + s - (d - s * 3);
        px = x;
        py = y + s * 0.04;
      }
      const fade = Math.sin(t * Math.PI);
      ctx.save();
      ctx.strokeStyle = rgba(this.palette.secondary, 0.35 * fade);
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = rgba(this.palette.primary, 0.65 * fade);
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    strokeWrappedPath(ctx, pa, pb, width, color, alpha, dash) {
      if (alpha <= 0.001) return;
      const horizontal = Math.abs(pa.x - pb.x) >= Math.abs(pa.y - pb.y);
      const outside = this.cellSize * 0.34;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      if (horizontal) {
        const edgeY =
          (pa.y + pb.y) * 0.5 < this.boardY + this.boardSize * 0.5
            ? this.boardY - outside
            : this.boardY + this.boardSize + outside;
        const midX = (pa.x + pb.x) * 0.5;
        ctx.quadraticCurveTo(pa.x, edgeY, midX, edgeY);
        ctx.quadraticCurveTo(pb.x, edgeY, pb.x, pb.y);
      } else {
        const edgeX =
          (pa.x + pb.x) * 0.5 < this.boardX + this.boardSize * 0.5
            ? this.boardX - outside
            : this.boardX + this.boardSize + outside;
        const midY = (pa.y + pb.y) * 0.5;
        ctx.quadraticCurveTo(edgeX, pa.y, edgeX, midY);
        ctx.quadraticCurveTo(edgeX, pb.y, pb.x, pb.y);
      }
      if (dash) ctx.setLineDash(dash);
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    drawFlowWhisper(ctx, game) {
      const cell = this.touchCell || this.hoverCell;
      if (!cell || !game || !game.grid) return;
      const tile = game.grid[idxOf(cell.r, cell.c)];
      if (!tile || tile.shape === 'LOCKED' || tile.shape === 'SINGULARITY') return;
      const ports = getPorts(tile);
      if (!ports.length) return;
      const dirs = [
        { dr: -1, dc: 0 },
        { dr: 0, dc: 1 },
        { dr: 1, dc: 0 },
        { dr: 0, dc: -1 },
      ];
      const { x, y } = this.cellCenter(cell.r, cell.c);
      const half = this.cellSize * 0.5;
      ctx.save();
      ctx.lineCap = 'round';
      for (const port of ports) {
        const d = dirs[port];
        const ex = x + d.dc * (half - 2);
        const ey = y + d.dr * (half - 2);
        const sx = x + d.dc * this.cellSize * 0.12;
        const sy = y + d.dr * this.cellSize * 0.12;
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = rgba(this.palette.primary, 0.22);
        ctx.lineWidth = Math.max(1.2, this.cellSize * 0.035);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        const atEdge =
          (d.dr === -1 && cell.r === 0) ||
          (d.dr === 1 && cell.r === GRID_SIZE - 1) ||
          (d.dc === -1 && cell.c === 0) ||
          (d.dc === 1 && cell.c === GRID_SIZE - 1);
        if (atEdge) {
          let or = cell.r;
          let oc = cell.c;
          if (d.dr === -1) or = GRID_SIZE - 1;
          else if (d.dr === 1) or = 0;
          else if (d.dc === -1) oc = GRID_SIZE - 1;
          else if (d.dc === 1) oc = 0;
          const op = this.cellCenter(or, oc);
          this.strokeWrappedPath(
            ctx,
            { x: ex, y: ey },
            op,
            Math.max(1.2, this.cellSize * 0.032),
            this.palette.secondary,
            0.26,
            [4, 5]
          );
        }
      }
      ctx.restore();
    }

    drawTouchHalo(ctx) {
      if (!this.touchCell) return;
      const p = Math.max(0, this.touchPulse || 0);
      if (p <= 0.01) return;
      const { x, y } = this.cellCenter(this.touchCell.r, this.touchCell.c);
      const gap = Math.max(4, this.cellSize * 0.08);
      const s = this.cellSize - gap;
      ctx.save();
      this.drawRoundedRect(ctx, x - s * 0.5, y - s * 0.5, s, s, Math.max(6, this.cellSize * 0.14));
      ctx.fillStyle = rgba(this.palette.primary, 0.1 * p);
      ctx.fill();
      ctx.strokeStyle = rgba(this.palette.primary, 0.55 * p);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    drawConstellations(ctx, game) {
      if (game && typeof game.hasFeature === 'function' && !game.hasFeature('popups')) return;
      const stars = game && game.constellationStars;
      if (!stars || stars.length === 0) return;
      const pts = stars.map((st) => ({ ...this.cellCenter(st.r, st.c), ttl: st.ttl }));
      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          if (
            Math.max(Math.abs(pts[i].x - pts[j].x), Math.abs(pts[i].y - pts[j].y)) <=
            this.cellSize * 3.05
          ) {
            ctx.strokeStyle = rgba(this.palette.secondary, 0.16);
            ctx.beginPath();
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);
      for (const p of pts) {
        const fade = Math.min(1, p.ttl / 3);
        const pulse = 0.85 + 0.15 * Math.sin(this.time * 2 + p.x * 0.02);
        const r = this.cellSize * 0.085 * pulse;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = rgba(this.palette.secondary, 0.5 * fade);
        ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.restore();
        ctx.fillStyle = rgba(this.palette.primary, 0.55 * fade);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.2, this.cellSize * 0.025), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawConstellationBlooms(ctx) {
      for (const b of this.constellationBlooms) {
        const life = Math.max(0, b.life);
        const t = 1 - life;
        const ease = 1 - Math.pow(1 - t, 3);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(t * 0.7);
        ctx.lineCap = 'round';
        for (let k = 0; k < 3; k++) {
          const r = this.cellSize * (0.38 + ease * (1.0 + k * 0.22));
          const a0 = k * 2.1 + t * 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, r, a0, a0 + Math.PI * 1.15);
          ctx.strokeStyle = rgba(k % 2 === 0 ? b.color : b.color2, life * 0.42 * (1 - k * 0.15));
          ctx.lineWidth = Math.max(1.2, this.cellSize * 0.045);
          ctx.stroke();
        }
        ctx.restore();
      }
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
      const duration = h.duration || 0.46;
      const elapsed = (1 - h.life) * duration;
      const age = 1 - h.life;
      const fadeIn = Math.min(1, age / 0.05);
      if (fadeIn <= 0) return;

      const clamp01 = (v) => Math.max(0, Math.min(1, v));
      const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      const glow = Math.max(0, Math.min(1, h.life / 0.14)) * fadeIn;
      const jumpLimit = this.cellSize * 1.5;
      const colors =
        h.colors && h.colors.length
          ? h.colors
          : [h.color || this.palette.primary, h.color2 || this.palette.secondary];
      const paths = (h.paths || []).filter((p) => p && p.length >= 2);
      const cx = h.centroid ? h.centroid.x : this.boardX + this.boardSize * 0.5;
      const cy = h.centroid ? h.centroid.y : this.boardY + this.boardSize * 0.5;

      const trace = clamp01(elapsed / 0.13);
      const snap = easeInOut(clamp01((elapsed - 0.10) / 0.14));
      const ribbonAlpha = fadeIn * clamp01((0.32 - elapsed) / 0.10);
      const oldAlpha = fadeIn * clamp01((0.22 - elapsed) / 0.12);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // The old conduits stay crisp for the first beat, then hand off to the snap.
      if (oldAlpha > 0.01) {
        for (let i = 0; i < h.cells.length; i++) {
          const t = h.cells[i];
          const { x, y } = this.cellCenter(t.r, t.c);
          const color = t.gold
            ? '#b45309'
            : this.sampleLoopColor(colors, i / Math.max(1, h.cells.length));
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate((t.rot || 0) * (Math.PI / 2));
          ctx.globalAlpha = oldAlpha;
          this.drawConduitGeometry(ctx, t.shape, this.cellSize, color, 1.05);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }

      if (ribbonAlpha > 0.01) {
        // Loop Afterimage: a thin, slightly displaced echo of the ribbon.
        if (h.afterimage) {
          const off = this.cellSize * (0.035 + 0.025 * snap);
          ctx.save();
          ctx.translate(off, off * 0.6);
          for (const path of paths) {
            const count = path.length;
            for (let i = 0; i < count; i++) {
              const a = path[i];
              const b = path[(i + 1) % count];
              const pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
              const pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
              const portal =
                Math.abs(pa.x - pb.x) > jumpLimit || Math.abs(pa.y - pb.y) > jumpLimit;
              const color = this.sampleLoopColor(colors, i / count);
              const width = Math.max(1.2, this.cellSize * 0.028);
              if (portal) {
                this.strokeWrappedPath(ctx, pa, pb, width, color, 0.16 * ribbonAlpha, null);
              } else {
                this.strokeLoopSegment(ctx, pa, pb, color, width, 0.16 * ribbonAlpha);
              }
            }
          }
          ctx.restore();
        }

        // One ribbon traces the loop, contracts slightly on the snap, then fades.
        for (const path of paths) {
          const count = path.length;
          for (let i = 0; i < count; i++) {
            const segStart = i / count;
            if (trace <= segStart) break;
            const a = path[i];
            const b = path[(i + 1) % count];
            let pa = this.cellCenter(Math.floor(a / GRID_SIZE), a % GRID_SIZE);
            let pb = this.cellCenter(Math.floor(b / GRID_SIZE), b % GRID_SIZE);
            const portal =
              Math.abs(pa.x - pb.x) > jumpLimit || Math.abs(pa.y - pb.y) > jumpLimit;
            if (!portal) {
              const frac = clamp01((trace - segStart) * count);
              if (frac < 1) {
                pb = { x: lerp(pa.x, pb.x, frac), y: lerp(pa.y, pb.y, frac) };
              }
              const cont = 1 - 0.07 * snap;
              pa = { x: cx + (pa.x - cx) * cont, y: cy + (pa.y - cy) * cont };
              pb = { x: cx + (pb.x - cx) * cont, y: cy + (pb.y - cy) * cont };
            }
            const color = this.sampleLoopColor(colors, i / count);
            if (portal) {
              this.strokeWrappedPath(
                ctx,
                pa,
                pb,
                this.cellSize * 0.3,
                color,
                0.1 * ribbonAlpha,
                null
              );
              this.strokeWrappedPath(
                ctx,
                pa,
                pb,
                this.cellSize * 0.15,
                color,
                0.35 * ribbonAlpha,
                null
              );
              this.strokeWrappedPath(
                ctx,
                pa,
                pb,
                Math.max(1.4, this.cellSize * 0.052),
                lerpHex(color, '#ffffff', 0.22),
                0.92 * ribbonAlpha,
                null
              );
            } else {
              this.strokeLoopSegment(
                ctx,
                pa,
                pb,
                color,
                this.cellSize * 0.3,
                0.1 * ribbonAlpha
              );
              this.strokeLoopSegment(
                ctx,
                pa,
                pb,
                color,
                this.cellSize * 0.15,
                0.35 * ribbonAlpha
              );
              this.strokeLoopSegment(
                ctx,
                pa,
                pb,
                lerpHex(color, '#ffffff', 0.22),
                Math.max(1.4, this.cellSize * 0.052),
                0.92 * ribbonAlpha
              );
            }
          }
        }

        // One tracer rides the ribbon; it is gone by the time the ring expands.
        if (elapsed <= 0.18) {
          const u = clamp01(elapsed / 0.14);
          for (const path of paths) {
            this.drawLoopTracer(ctx, path, u, colors[0], 0.82, ribbonAlpha, jumpLimit);
          }
        }
      }

      // Quiet shock ring expands from the loop centroid.
      const ringT = clamp01((elapsed - 0.1) / 0.18);
      if (ringT > 0 && ringT < 1) {
        const ringColor = h.gold
          ? '#d97706'
          : h.supernova
          ? '#e11d48'
          : h.color2 || this.palette.secondary;
        const ringAlpha = h.supernova ? 0.42 : 0.28;
        ctx.beginPath();
        ctx.arc(cx, cy, this.cellSize * (0.45 + ringT), 0, Math.PI * 2);
        ctx.strokeStyle = rgba(ringColor, (1 - ringT) * ringAlpha);
        ctx.lineWidth = Math.max(1.2, this.cellSize * 0.035 * (1 - ringT * 0.5));
        ctx.stroke();
        if (h.multi) {
          ctx.beginPath();
          ctx.arc(cx, cy, this.cellSize * (0.25 + ringT * 0.8), 0, Math.PI * 2);
          ctx.strokeStyle = rgba(colors[1 % colors.length], (1 - ringT) * 0.2);
          ctx.lineWidth = Math.max(1, this.cellSize * 0.025 * (1 - ringT * 0.5));
          ctx.stroke();
        }
      }

      // Corner-spanning loops pull a brief current around the whole board edge.
      if (h.perimeter && glow > 0.01) {
        ctx.save();
        const inset = this.cellSize * 0.05;
        this.drawRoundedRect(
          ctx,
          this.boardX + inset,
          this.boardY + inset,
          this.boardSize - inset * 2,
          this.boardSize - inset * 2,
          Math.max(8, this.cellSize * 0.18)
        );
        ctx.setLineDash([this.cellSize * 0.35, this.cellSize * 0.5]);
        ctx.lineDashOffset = -elapsed * this.cellSize * 7;
        ctx.strokeStyle = rgba(colors[1 % colors.length], 0.32 * glow);
        ctx.lineWidth = Math.max(1.4, this.cellSize * 0.04);
        ctx.stroke();
        ctx.restore();
      }

      // Small afterglow dot lingers at the centroid as the new tiles settle.
      const afterT =
        clamp01((elapsed - 0.22) / 0.08) * clamp01((duration - elapsed) / 0.12);
      if (afterT > 0.01) {
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(2, this.cellSize * 0.055), 0, Math.PI * 2);
        ctx.fillStyle = rgba(h.gold ? '#f59e0b' : colors[0], 0.45 * afterT);
        ctx.fill();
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
