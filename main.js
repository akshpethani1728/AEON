(function () {
  'use strict';

  const {
    STORAGE_KEY,
    EPOCHS,
    ACHIEVEMENTS,
    FEATURE_LABELS,
    BOARD_TIERS,
    AeonGame,
    getEpochMeta,
    getEpochThreshold,
    idxOf,
  } = window.AeonCore;

  const audio = window.AeonAudio;

  function formatNumber(n) {
    return Number(n).toLocaleString('en-US');
  }

  // DOM Elements
  const canvas = document.getElementById('game-canvas');
  const stageEl = document.getElementById('board-stage');
  const ambientBg = document.getElementById('ambient-bg');

  const epochLabelEl = document.getElementById('epoch-label');
  const nextAnomalyEl = document.getElementById('next-anomaly-label');
  const milestoneNumsEl = document.getElementById('milestone-numbers');
  const milestoneFillEl = document.getElementById('milestone-fill');
  const milestoneTrackEl = document.querySelector('.milestone-track');

  const statResonanceEl = document.getElementById('stat-resonance');
  const statLoopsEl = document.getElementById('stat-loops');
  const hintLineEl = document.getElementById('hint-line');

  const toastEl = document.getElementById('anomaly-toast');
  const toastKickerEl = document.getElementById('toast-kicker');
  const toastTitleEl = document.getElementById('toast-title');
  const toastDescEl = document.getElementById('toast-desc');

  const celebrateLayer = document.getElementById('celebrate-layer');
  const celebrateKickerEl = document.getElementById('celebrate-kicker');
  const celebrateTitleEl = document.getElementById('celebrate-title');
  const celebrateDescEl = document.getElementById('celebrate-desc');

  const btnSound = document.getElementById('btn-sound');
  const iconSoundOn = document.getElementById('icon-sound-on');
  const iconSoundOff = document.getElementById('icon-sound-off');

  const btnFullscreen = document.getElementById('btn-fullscreen');
  const iconFsEnter = document.getElementById('icon-fs-enter');
  const iconFsExit = document.getElementById('icon-fs-exit');

  const btnCodex = document.getElementById('btn-codex');
  const codexCountEl = document.getElementById('codex-count');
  const codexDotEl = document.getElementById('codex-dot');

  const codexModal = document.getElementById('codex-modal');
  const btnCloseCodex = document.getElementById('btn-close-codex');
  const codexEpochSub = document.getElementById('codex-epoch-sub');
  const codexAnomaliesEl = document.getElementById('codex-anomalies');
  const codexSecretsSub = document.getElementById('codex-secrets-sub');
  const codexSecretsEl = document.getElementById('codex-secrets');
  const codexTelemetryEl = document.getElementById('codex-telemetry');
  const codexOverviewSub = document.getElementById('codex-overview-sub');
  const codexOverviewEl = document.getElementById('codex-overview');
  const codexAnalyticsSub = document.getElementById('codex-analytics-sub');
  const codexChartsEl = document.getElementById('codex-charts');
  const btnReset = document.getElementById('btn-reset');

  const CHAIN_COLORS = {
    Loops: '#0f766e',
    Resonance: '#1d4ed8',
    Control: '#b45309',
    Technique: '#6d28d9',
    Dedication: '#be123c',
    Continuum: '#047857',
  };

  function mkEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  // Native CSS cursor image tracks the mouse 1:1; this adds the click ripple.
  function spawnClickRipple(x, y) {
    const ripple = document.createElement('span');
    ripple.className = 'cursor-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    document.body.appendChild(ripple);
    setTimeout(() => ripple.remove(), 560);
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    spawnClickRipple(e.clientX, e.clientY);
  });

  // Load saved game or start fresh
  function loadSavedGame() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return new AeonGame(JSON.parse(raw));
      }
    } catch (_) {}
    return new AeonGame();
  }

  let game = loadSavedGame();
  const renderer = new window.AeonRenderer(canvas, stageEl);

  function saveGame() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(game.serialize()));
    } catch (_) {}
  }

  // Toast Notification Queue
  const toastQueue = [];
  let toastActive = false;
  let toastTimer = null;

  function enqueueToast(kicker, title, desc, isDiscovery = false) {
    toastQueue.push({ kicker, title, desc, isDiscovery });
    if (!toastActive) processToastQueue();
  }

  function processToastQueue() {
    if (toastQueue.length === 0) {
      toastActive = false;
      return;
    }
    toastActive = true;
    const item = toastQueue.shift();
    toastKickerEl.textContent = item.kicker;
    toastTitleEl.textContent = item.title;
    toastDescEl.textContent = item.desc;
    toastEl.classList.toggle('discovery', !!item.isDiscovery);
    toastEl.classList.add('visible');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('visible');
      setTimeout(() => {
        processToastQueue();
      }, 360);
    }, 3100);
  }

  // Milestone Celebration
  let celebrateTimer = null;
  function celebrate(kicker, title, desc) {
    celebrateKickerEl.textContent = kicker;
    celebrateTitleEl.textContent = title;
    celebrateDescEl.textContent = desc;
    celebrateLayer.classList.remove('show');
    void celebrateLayer.offsetWidth;
    celebrateLayer.classList.add('show');
    clearTimeout(celebrateTimer);
    celebrateTimer = setTimeout(() => {
      celebrateLayer.classList.remove('show');
    }, 2600);
  }

  // Glassmorphism theme auto-unlocks with the 8x8 matrix
  function syncTheme() {
    const glass = game.boardTier >= 1 || game.discoveries.has('loops_15');
    document.body.classList.toggle('theme-glass', glass);
    renderer.setGlass(glass);
    return glass;
  }

  // HUD Sync
  function syncHUD() {
    syncTheme();
    const meta = game.getCurrentMeta();
    const prevThresh = game.getPrevMilestoneThreshold();
    const nextThresh = game.getNextMilestoneThreshold();
    const span = Math.max(1, nextThresh - prevThresh);
    const pct = Math.max(0, Math.min(100, ((game.resonance - prevThresh) / span) * 100));

    epochLabelEl.textContent = `EPOCH ${meta.index} · ${meta.name}`;
    nextAnomalyEl.textContent =
      meta.index + 1 < EPOCHS.length ? 'NEXT ANOMALY · ???' : 'NEXT CONVERGENCE · ???';

    const imminent = pct >= 75;
    nextAnomalyEl.classList.toggle('imminent', imminent);
    milestoneTrackEl.classList.toggle('pulsing', imminent);
    milestoneTrackEl.setAttribute('aria-valuenow', String(Math.round(pct)));
    milestoneFillEl.style.width = `${pct.toFixed(1)}%`;
    milestoneNumsEl.textContent = `${game.resonance} / ${nextThresh}`;

    statResonanceEl.textContent = String(game.resonance);
    statLoopsEl.textContent = String(game.loopsClosed);

    // Update ambient palette
    renderer.syncPalette(meta.palette);
    document.documentElement.style.setProperty('--accent-primary', meta.palette.primary);
    document.documentElement.style.setProperty('--accent-secondary', meta.palette.secondary);
    ambientBg.style.setProperty('--epoch-glow', meta.palette.bgGlow);

    // Archive pill
    const unlockedCore = Math.min(EPOCHS.length, game.epoch + 1);
    codexCountEl.textContent = `ARCHIVE · ${unlockedCore}/${EPOCHS.length}`;

    // Hint line fading
    if (game.loopsClosed >= 3) {
      hintLineEl.style.opacity = '0';
    } else if (game.loopsClosed >= 1) {
      hintLineEl.classList.add('faded');
      hintLineEl.textContent = 'Close larger loops · Unlock achievements to expand the matrix';
    } else {
      hintLineEl.style.opacity = '';
      hintLineEl.classList.remove('faded');
      hintLineEl.textContent = 'Tap or click to rotate · Right-click to reverse · Close a loop to begin';
    }
  }

  function syncSoundButton() {
    iconSoundOn.classList.toggle('hidden', audio.muted);
    iconSoundOff.classList.toggle('hidden', !audio.muted);
    btnSound.dataset.tooltip = audio.muted ? 'Unmute sound (M)' : 'Mute sound (M)';
    btnSound.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
    btnSound.setAttribute('aria-pressed', String(!audio.muted));
  }

  function syncFullscreenButton() {
    if (!btnFullscreen) return;
    const active = !!document.fullscreenElement;
    iconFsEnter.classList.toggle('hidden', active);
    iconFsExit.classList.toggle('hidden', !active);
    btnFullscreen.dataset.tooltip = active ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
    btnFullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    btnFullscreen.setAttribute('aria-pressed', String(active));
  }

  async function toggleFullscreen() {
    if (!document.fullscreenEnabled) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (_) {}
    syncFullscreenButton();
  }

  // Codex Modal Rendering
  const CHAIN_ORDER = [];
  for (const a of ACHIEVEMENTS) {
    if (!CHAIN_ORDER.includes(a.chain)) CHAIN_ORDER.push(a.chain);
  }

  function chainAchievements(chain) {
    return ACHIEVEMENTS.filter((a) => a.chain === chain);
  }

  function renderOverview(meta, matrix) {
    const total = ACHIEVEMENTS.length;
    const unlocked = game.discoveries.size;
    const pct = total > 0 ? Math.round((unlocked / total) * 100) : 0;
    codexOverviewSub.textContent = `${pct}% complete · ${unlocked} of ${total} achievements`;

    codexOverviewEl.innerHTML = '';

    const ringCard = mkEl('div', 'overview-card ring-card');
    const ring = mkEl('div', 'progress-ring');
    ring.style.setProperty('--pct', String(pct));
    const ringInner = mkEl('div', 'progress-ring-inner');
    ringInner.append(mkEl('div', 'ring-value', `${pct}%`), mkEl('div', 'ring-label', 'COMPLETE'));
    ring.appendChild(ringInner);
    const ringCopy = mkEl('div', 'ring-copy');
    ringCopy.append(
      mkEl('div', 'overview-label', 'ACHIEVEMENT COMPLETION'),
      mkEl('div', 'overview-value', `${unlocked} / ${total}`),
      mkEl('div', 'overview-sub', `Longest loop ${game.longestLoop || 0} tiles`)
    );
    ringCard.append(ring, ringCopy);
    codexOverviewEl.appendChild(ringCard);

    const glass = document.body.classList.contains('theme-glass');
    const nextTier = game.getNextBoardTier ? game.getNextBoardTier() : null;
    const cards = [
      ['RESONANCE', formatNumber(game.resonance), meta.name],
      ['LOOPS CLOSED', formatNumber(game.loopsClosed), `${formatNumber(game.moves)} rotations`],
      [
        'TILES CLEARED',
        formatNumber(game.counters.totalTiles),
        `Gold ${formatNumber(game.counters.goldTiles)} · Enclosed ${formatNumber(game.counters.enclosedTiles)}`,
      ],
      [
        'MATRIX',
        `${matrix} × ${matrix}`,
        nextTier
          ? `Next: ${nextTier.size}×${nextTier.size} via ${nextTier.achievement ? nextTier.achievement.name : 'achievement'}`
          : 'Maximum matrix',
      ],
      [
        'INTERFACE',
        glass ? 'Glassmorphism' : 'Minimal Light',
        glass ? 'Glass theme active' : 'Unlocks with 8×8 matrix',
      ],
    ];
    for (const [label, value, sub] of cards) {
      const card = mkEl('div', 'overview-card');
      card.append(
        mkEl('div', 'overview-label', label),
        mkEl('div', 'overview-value', value),
        mkEl('div', 'overview-sub', sub)
      );
      codexOverviewEl.appendChild(card);
    }

    const featureCard = mkEl('div', 'overview-card overview-features');
    featureCard.appendChild(mkEl('div', 'overview-label', 'EFFECTS & FEATURES'));
    const chips = mkEl('div', 'feature-chips');
    for (const key of Object.keys(FEATURE_LABELS)) {
      const on = game.hasFeature(key);
      chips.appendChild(mkEl('span', `feature-chip ${on ? 'on' : 'off'}`, FEATURE_LABELS[key]));
    }
    chips.appendChild(mkEl('span', `feature-chip ${glass ? 'on' : 'off'}`, 'Glass Theme'));
    featureCard.appendChild(chips);
    codexOverviewEl.appendChild(featureCard);
  }

  function chartCard(title, subtitle) {
    const card = mkEl('div', 'chart-card');
    const head = mkEl('div', 'chart-card-head');
    head.append(mkEl('span', 'chart-title', title));
    if (subtitle) head.append(mkEl('span', 'chart-sub', subtitle));
    card.appendChild(head);
    return card;
  }

  function renderCharts() {
    codexChartsEl.innerHTML = '';
    codexAnalyticsSub.textContent = `Epoch ${game.epoch} · ${game.loopHistory.length} recent loops`;

    // 1. Chain completion bars
    const chainCard = chartCard('CHAIN COMPLETION', `${game.discoveries.size}/${ACHIEVEMENTS.length}`);
    for (const chain of CHAIN_ORDER) {
      const list = chainAchievements(chain);
      const done = list.filter((a) => game.discoveries.has(a.id)).length;
      const pct = list.length > 0 ? Math.round((done / list.length) * 100) : 0;
      const row = mkEl('div', 'chart-row');
      row.style.setProperty('--bar-color', CHAIN_COLORS[chain] || 'var(--accent-primary)');
      const top = mkEl('div', 'chart-row-head');
      top.append(mkEl('span', 'chart-label', chain), mkEl('span', 'chart-value', `${done}/${list.length} · ${pct}%`));
      const track = mkEl('div', 'chart-track');
      const fill = mkEl('div', 'chart-fill');
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      row.append(top, track);
      chainCard.appendChild(row);
    }
    codexChartsEl.appendChild(chainCard);

    // 2. Recent loop yield sparkline
    const history = game.loopHistory.slice(-18);
    const sparkCard = chartCard('RECENT LOOP YIELD', history.length ? `Last ${history.length}` : 'No data');
    if (history.length === 0) {
      sparkCard.appendChild(mkEl('div', 'chart-empty', 'Close a loop to start plotting Resonance yield.'));
    } else {
      const maxGain = Math.max(...history.map((h) => h.gained), 1);
      const spark = mkEl('div', 'sparkline');
      for (const h of history) {
        const bar = mkEl('div', 'spark-bar');
        bar.title = `${h.length} tiles · +${h.gained}`;
        const fill = mkEl('div', 'spark-bar-fill');
        fill.style.height = `${Math.max(8, Math.round((h.gained / maxGain) * 100))}%`;
        bar.appendChild(fill);
        spark.appendChild(bar);
      }
      const avg = Math.round(history.reduce((sum, h) => sum + h.gained, 0) / history.length);
      const metaRow = mkEl('div', 'spark-meta');
      metaRow.append(mkEl('span', '', `AVG +${formatNumber(avg)}`), mkEl('span', '', `PEAK +${formatNumber(maxGain)}`));
      sparkCard.append(spark, metaRow);
    }
    codexChartsEl.appendChild(sparkCard);

    // 3. Technique mix bars
    const techCard = chartCard('TECHNIQUE MIX', 'Lifetime events');
    const techItems = [
      ['Big loops (10+)', game.counters.bigLoops, '#0f766e'],
      ['Multi-loops', game.counters.multiLoops, '#1d4ed8'],
      ['Gold loops', game.counters.goldLoops, '#b45309'],
      ['Contained loops', game.counters.containmentLoops, '#6d28d9'],
      ['Supernovas', game.counters.supernovas, '#be123c'],
      ['Echo cascades', game.counters.echoCascades, '#047857'],
      ['Portal loops', game.counters.portalLoops, '#be185d'],
      ['Constellation blooms', game.counters.constellationBlooms || 0, '#7c3aed'],
      ['Pure curve loops', game.counters.curveLoops, '#0e7490'],
    ];
    const techMax = Math.max(...techItems.map((item) => item[1]), 1);
    for (const [label, value, color] of techItems) {
      const row = mkEl('div', 'chart-row');
      row.style.setProperty('--bar-color', color);
      const top = mkEl('div', 'chart-row-head');
      top.append(mkEl('span', 'chart-label', label), mkEl('span', 'chart-value', formatNumber(value)));
      const track = mkEl('div', 'chart-track');
      const fill = mkEl('div', 'chart-fill');
      fill.style.width = `${Math.round((value / techMax) * 100)}%`;
      track.appendChild(fill);
      row.append(top, track);
      techCard.appendChild(row);
    }
    codexChartsEl.appendChild(techCard);

    // 4. Epoch ladder
    const epochCard = chartCard('EPOCH LADDER', `Epoch ${game.epoch}`);
    const ladder = mkEl('div', 'epoch-ladder');
    for (const ep of EPOCHS) {
      const state = game.epoch > ep.index ? 'done' : game.epoch === ep.index ? 'current' : 'locked';
      const step = mkEl('div', `epoch-step ${state}`);
      step.append(
        mkEl('span', 'epoch-step-name', `${ep.index} · ${ep.anomaly}`),
        mkEl(
          'span',
          'epoch-step-val',
          state === 'locked' ? formatNumber(ep.threshold) : state === 'current' ? 'ACTIVE' : 'CLEARED'
        )
      );
      ladder.appendChild(step);
    }
    epochCard.appendChild(ladder);
    codexChartsEl.appendChild(epochCard);
  }

  function renderAchievements() {
    codexSecretsEl.innerHTML = '';
    for (const chain of CHAIN_ORDER) {
      const list = chainAchievements(chain);
      const done = list.filter((a) => game.discoveries.has(a.id)).length;
      const pct = list.length > 0 ? Math.round((done / list.length) * 100) : 0;

      const group = mkEl('div', 'achievement-chain');
      group.style.setProperty('--chain-color', CHAIN_COLORS[chain] || 'var(--accent-primary)');
      const head = mkEl('div', 'achievement-chain-head');
      const headTop = mkEl('div', 'achievement-chain-headtop');
      const titleWrap = mkEl('div', 'achievement-chain-title');
      titleWrap.append(mkEl('span', 'chain-dot'), mkEl('span', 'achievement-chain-name', chain));
      headTop.append(titleWrap, mkEl('div', 'achievement-chain-count', `${done} / ${list.length} unlocked`));
      const track = mkEl('div', 'achievement-chain-track');
      const fill = mkEl('div', 'achievement-chain-fill');
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      head.append(headTop, track);
      group.appendChild(head);

      const grid = mkEl('div', 'secrets-grid');
      for (const a of list) {
        const unlocked = game.discoveries.has(a.id);
        const prog = game.getAchievementProgress(a);
        const chip = mkEl('div', `secret-chip ${unlocked ? 'unlocked' : 'locked'}`);

        const chipHead = mkEl('div', 'secret-head');
        chipHead.append(mkEl('div', 'secret-name', a.name), mkEl('div', 'secret-status', unlocked ? 'UNLOCKED' : 'LOCKED'));

        const hint = mkEl('div', 'secret-hint', a.hint);

        const bar = mkEl('div', 'secret-progress');
        const barFill = mkEl('div', 'secret-fill');
        barFill.style.width = `${Math.round(prog.pct * 100)}%`;
        bar.appendChild(barFill);

        const metaRow = mkEl('div', 'secret-progress-meta');
        metaRow.append(
          mkEl('span', '', `${formatNumber(prog.value)} / ${formatNumber(prog.target)}`),
          mkEl('span', '', unlocked ? 'DONE' : `${Math.floor(prog.pct * 100)}%`)
        );

        chip.append(chipHead, hint, bar, metaRow);

        if (a.unlocks && a.unlocks.length > 0) {
          chip.appendChild(
            mkEl('div', 'secret-reward', `Unlocks: ${a.unlocks.map((k) => FEATURE_LABELS[k] || k).join(' · ')}`)
          );
        }
        const tierUnlock = BOARD_TIERS.find((t) => t.unlockId === a.id);
        if (tierUnlock) {
          chip.appendChild(mkEl('div', 'secret-reward', `Expands matrix to ${tierUnlock.size}×${tierUnlock.size}`));
        }

        grid.appendChild(chip);
      }

      group.appendChild(grid);
      codexSecretsEl.appendChild(group);
    }
  }

  function renderCodex() {
    const meta = game.getCurrentMeta();
    const matrix = game.getActiveSize();
    const nextTier = game.getNextBoardTier ? game.getNextBoardTier() : null;
    codexEpochSub.textContent = `Epoch ${meta.index} · ${meta.name} · ${matrix}×${matrix}`;
    codexSecretsSub.textContent = nextTier
      ? `${game.discoveries.size} / ${ACHIEVEMENTS.length} · ${nextTier.size}×${nextTier.size} at "${nextTier.achievement ? nextTier.achievement.name : 'next tier'}"`
      : `${game.discoveries.size} / ${ACHIEVEMENTS.length}`;

    renderOverview(meta, matrix);
    renderCharts();

    // Anomalies list
    codexAnomaliesEl.innerHTML = '';
    for (const ep of EPOCHS) {
      const unlocked = game.epoch >= ep.index;
      const isNext = game.epoch + 1 === ep.index;
      const card = mkEl('div', `codex-card ${unlocked ? 'unlocked' : isNext ? 'next-up' : 'locked'}`);

      const top = mkEl(
        'div',
        'card-top',
        unlocked ? `EPOCH ${ep.index} · ACTIVE` : isNext ? `AWAKENS AT ${ep.threshold}` : 'LOCKED MYSTERY'
      );
      const name = mkEl('div', 'card-name', unlocked ? ep.anomaly : '???');
      const desc = mkEl(
        'div',
        'card-desc',
        unlocked
          ? ep.desc
          : isNext
          ? 'Reach the next Resonance milestone to unveil this phenomenon.'
          : 'Hidden deeper in the continuum.'
      );

      card.append(top, name, desc);
      codexAnomaliesEl.appendChild(card);
    }

    // If in Infinite Convergence (Epoch 8+), append active mutator card
    if (meta.isConvergence) {
      const card = mkEl('div', 'codex-card unlocked');
      card.append(
        mkEl('div', 'card-top', `${meta.name} · MUTATOR`),
        mkEl('div', 'card-name', meta.anomaly),
        mkEl('div', 'card-desc', meta.desc)
      );
      codexAnomaliesEl.appendChild(card);
    }

    renderAchievements();

    // Telemetry
    const items = [
      ['RESONANCE', formatNumber(game.resonance)],
      ['LOOPS', formatNumber(game.loopsClosed)],
      ['LONGEST', game.longestLoop ? `${game.longestLoop} tiles` : '—'],
      ['BEST BURST', game.bestBurst ? `+${formatNumber(game.bestBurst)}` : '—'],
      ['MATRIX', `${matrix}×${matrix}`],
      ['TILES CLEARED', formatNumber(game.counters.totalTiles)],
      ['GOLD LOOPS', formatNumber(game.counters.goldLoops)],
      ['SUPERNOVAS', formatNumber(game.counters.supernovas)],
      ['ACHIEVEMENTS', `${game.discoveries.size}/${ACHIEVEMENTS.length}`],
    ];
    codexTelemetryEl.innerHTML = '';
    for (const [lbl, val] of items) {
      const box = mkEl('div', 'telemetry-box');
      box.append(mkEl('div', 'telemetry-label', lbl), mkEl('div', 'telemetry-val', val));
      codexTelemetryEl.appendChild(box);
    }
  }

  function openCodex() {
    codexDotEl.classList.add('hidden');
    renderCodex();
    codexModal.classList.remove('hidden');
    btnCodex.setAttribute('aria-expanded', 'true');
  }

  function closeCodex() {
    codexModal.classList.add('hidden');
    btnCodex.setAttribute('aria-expanded', 'false');
    resetArmed = false;
    btnReset.textContent = 'Reset Continuum';
    btnReset.classList.remove('armed');
  }

  // Tile Interaction
  function handleBoardClick(clientX, clientY, dir) {
    const cell = renderer.hitTest(clientX, clientY);
    if (!cell) return;

    const result = game.rotateTile(cell.r, cell.c, dir);
    if (!result) return;

    if (result.blocked) {
      audio.playBlocked();
      return;
    }

    for (const rotInfo of result.rotatedTiles) {
      renderer.onTileRotated(rotInfo);
    }

    if (!result.loopClosed) {
      const idx = idxOf(cell.r, cell.c);
      const cid = result.analysis.compId[idx];
      const deg = cid >= 0 ? result.analysis.compSizes[cid] : 0;
      audio.playRotate(deg);
      saveGame();
      return;
    }

    // Loop closed!
    const isGold = result.tags.some((t) => t.includes('GOLD'));
    const isSupernova = (result.harvestedSingularities || []).length > 0;

    audio.playLoopClosed(result.clearedCells.length, isGold, isSupernova);
    renderer.onLoopResolved(result, game);

    if (result.morphedCells && result.morphedCells.length > 0) {
      renderer.onTilesMutated(result.morphedCells, game.grid, '#475569');
    }
    if (result.upgradedCells && result.upgradedCells.length > 0) {
      renderer.onTilesMutated(result.upgradedCells, game.grid, '#9f1239');
    }

    if (result.newAchievements && result.newAchievements.length > 0) {
      codexDotEl.classList.remove('hidden');
      audio.playDiscovery();
      for (const d of result.newAchievements) {
        const kicker = d.unlocks && d.unlocks.length > 0 ? 'FEATURE UNLOCKED' : 'ACHIEVEMENT UNLOCKED';
        enqueueToast(kicker, d.name, d.hint, true);
      }
    }

    if (result.unlockedEpochs && result.unlockedEpochs.length > 0) {
      codexDotEl.classList.remove('hidden');
      audio.playEpochAwakened();
      renderer.triggerWow();
      for (const epMeta of result.unlockedEpochs) {
        const kicker = epMeta.isConvergence
          ? 'CONVERGENCE SHIFT'
          : `MILESTONE · EPOCH ${epMeta.index} UNLOCKED`;
        celebrate(kicker, epMeta.anomaly, epMeta.desc);
      }
    }

    if (result.boardExpanded) {
      codexDotEl.classList.remove('hidden');
      syncTheme();
      renderer.triggerWow();
      const s = result.boardSize;
      if (s === 8) {
        celebrate(
          'THEME UNLOCKED · MATRIX EXPANDED',
          '8 × 8 GLASS CONTINUUM',
          'Outer cells are now unlocked. A glassmorphism theme is active across the interface.'
        );
      } else {
        celebrate('MATRIX EXPANDED', `${s} × ${s} GRID`, 'Outer cells are now unlocked. Bigger board, bigger loops.');
      }
    }

    syncHUD();
    saveGame();
  }

  // Event Listeners
  const TOUCH_SLOP = 10;
  let touchGesture = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    if (!codexModal.classList.contains('hidden')) return;
    if (e.pointerType === 'touch') {
      if (e.isPrimary === false) return;
      const cell = renderer.hitTest(e.clientX, e.clientY);
      renderer.hoverCell = null;
      if (!cell) {
        touchGesture = null;
        renderer.touchCell = null;
        renderer.touchPulse = 0;
        return;
      }
      touchGesture = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        cell,
        moved: false,
      };
      renderer.touchCell = cell;
      renderer.touchPulse = 1;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
      if (e.cancelable) e.preventDefault();
      return;
    }
    const isCCW = e.button === 2 || e.shiftKey;
    if (e.button !== 0 && e.button !== 2) return;
    handleBoardClick(e.clientX, e.clientY, isCCW ? -1 : 1);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      if (touchGesture && e.pointerId === touchGesture.id) {
        const dx = e.clientX - touchGesture.x;
        const dy = e.clientY - touchGesture.y;
        if (dx * dx + dy * dy > TOUCH_SLOP * TOUCH_SLOP) {
          touchGesture.moved = true;
          renderer.touchCell = null;
          renderer.touchPulse = 0;
        }
      }
      return;
    }
    renderer.hoverCell = renderer.hitTest(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') {
      const g = touchGesture;
      touchGesture = null;
      if (g && g.id === e.pointerId && !g.moved) {
        const dx = e.clientX - g.x;
        const dy = e.clientY - g.y;
        if (dx * dx + dy * dy <= TOUCH_SLOP * TOUCH_SLOP) {
          renderer.touchCell = g.cell;
          renderer.touchPulse = 1;
          handleBoardClick(g.x, g.y, 1);
        }
      }
      try {
        if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
      return;
    }
  });

  canvas.addEventListener('pointercancel', (e) => {
    if (e.pointerType === 'touch') {
      if (touchGesture && touchGesture.id === e.pointerId) touchGesture = null;
      renderer.touchCell = null;
      renderer.touchPulse = 0;
      return;
    }
    renderer.hoverCell = null;
  });

  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    renderer.hoverCell = null;
  });

  canvas.addEventListener('lostpointercapture', (e) => {
    if (touchGesture && touchGesture.id === e.pointerId) touchGesture = null;
  });

  btnSound.addEventListener('click', () => {
    audio.toggleMute();
    syncSoundButton();
  });

  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreenButton);
  }

  btnCodex.addEventListener('click', openCodex);
  btnCloseCodex.addEventListener('click', closeCodex);
  codexModal.addEventListener('click', (e) => {
    if (e.target === codexModal) closeCodex();
  });

  let resetArmed = false;
  let resetTimer = null;
  btnReset.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      btnReset.textContent = 'Click again to confirm';
      btnReset.classList.add('armed');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        btnReset.textContent = 'Reset Continuum';
        btnReset.classList.remove('armed');
      }, 3000);
      return;
    }
    resetArmed = false;
    clearTimeout(resetTimer);
    btnReset.textContent = 'Reset Continuum';
    btnReset.classList.remove('armed');
    game = new AeonGame();
    renderer.tileAnims.clear();
    renderer.particles = [];
    renderer.pulses = [];
    renderer.popups = [];
    renderer.motes = [];
    renderer.colorWaves = [];
    renderer.loopHighlights = [];
    renderer.constellationBlooms = [];
    renderer.boardFlash = 0;
    renderer.touchCell = null;
    renderer.touchPulse = 0;
    saveGame();
    syncHUD();
    closeCodex();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !codexModal.classList.contains('hidden')) {
      closeCodex();
    } else if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      audio.toggleMute();
      syncSoundButton();
    } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (document.fullscreenEnabled) toggleFullscreen();
    } else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (codexModal.classList.contains('hidden')) openCodex();
      else closeCodex();
    }
  });

  // Responsive Canvas Resize
  const ro = new ResizeObserver(() => renderer.resize());
  ro.observe(stageEl);
  window.addEventListener('resize', () => renderer.resize());

  // Main 60fps Animation Loop
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    renderer.update(dt, game);
    renderer.render(game);
    requestAnimationFrame(frame);
  }

  // Initial sync & launch
  syncSoundButton();
  if (btnFullscreen) {
    btnFullscreen.classList.toggle('hidden', !document.fullscreenEnabled);
    syncFullscreenButton();
  }
  syncHUD();
  requestAnimationFrame(frame);
})();
