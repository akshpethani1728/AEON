(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AeonCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // The board is always GRID_SIZE x GRID_SIZE internally. Only cells inside the
  // current active tier are playable; the outer region is rendered as locked
  // slots and becomes available as the player unlocks achievements.
  const GRID_SIZE = 10;
  const BASE_SIZE = 6;
  const STORAGE_KEY = 'aeon_continuum_save_v1';

  const BOARD_TIERS = [
    { size: BASE_SIZE, unlockId: null },
    { size: 8, unlockId: 'loops_15' },
    { size: 10, unlockId: 'loops_40' },
  ];

  const CONSTELLATION_TTL = 12;
  const CONSTELLATION_LINK_RANGE = 3;

  function activeOffset(size) {
    return Math.floor((GRID_SIZE - size) / 2);
  }

  function tierForDiscoveries(discoveries) {
    const set = discoveries instanceof Set ? discoveries : new Set(discoveries || []);
    let tier = 0;
    for (let i = 0; i < BOARD_TIERS.length; i++) {
      const id = BOARD_TIERS[i].unlockId;
      if (id === null || set.has(id)) tier = i;
    }
    return tier;
  }

  // Directions: 0 = N, 1 = E, 2 = S, 3 = W
  const DIRS = [
    { dr: -1, dc: 0 },
    { dr: 0, dc: 1 },
    { dr: 1, dc: 0 },
    { dr: 0, dc: -1 },
  ];

  const BASE_PORTS = {
    CURVE: [0, 1],
    STRAIGHT: [0, 2],
    TEE: [0, 1, 3],
    CROSS: [0, 1, 2, 3],
    SINGULARITY: [],
    LOCKED: [],
  };

  const EPOCHS = [
    {
      index: 0,
      name: 'GENESIS',
      anomaly: 'Pure Conduits',
      threshold: 0,
      desc: 'Rotate conduits to close energy loops.',
      palette: { primary: '#0f766e', secondary: '#1d4ed8', bgGlow: 'rgba(15, 118, 110, 0.06)' },
    },
    {
      index: 1,
      name: 'CHROMATIC',
      anomaly: 'Solar Gold Cores',
      threshold: 50,
      desc: 'Gold conduits amplify any closed loop for 2x Resonance.',
      palette: { primary: '#0f766e', secondary: '#b45309', bgGlow: 'rgba(180, 83, 9, 0.06)' },
    },
    {
      index: 2,
      name: 'ENTANGLED',
      anomaly: 'Quantum Twins',
      threshold: 150,
      desc: 'Linked twin conduits rotate together across the board.',
      palette: { primary: '#0e7490', secondary: '#6d28d9', bgGlow: 'rgba(109, 40, 217, 0.06)' },
    },
    {
      index: 3,
      name: 'SINGULARITY',
      anomaly: 'Gravity Well',
      threshold: 320,
      desc: 'Enclose a Gravity Well inside a loop without touching it to trigger a Supernova.',
      palette: { primary: '#1d4ed8', secondary: '#be123c', bgGlow: 'rgba(190, 18, 60, 0.06)' },
    },
    {
      index: 4,
      name: 'ECHOES',
      anomaly: 'Temporal Echoes',
      threshold: 550,
      desc: 'Closed loops leave ghost echoes; overlap one within 4 moves for an Echo Cascade.',
      palette: { primary: '#047857', secondary: '#1d4ed8', bgGlow: 'rgba(4, 120, 87, 0.06)' },
    },
    {
      index: 5,
      name: 'TOROIDAL',
      anomaly: 'Edge Portals',
      threshold: 850,
      desc: 'Outer borders wrap seamlessly across opposite edges.',
      palette: { primary: '#0e7490', secondary: '#be185d', bgGlow: 'rgba(190, 24, 93, 0.06)' },
    },
    {
      index: 6,
      name: 'ALCHEMY',
      anomaly: 'Phase Morphers',
      threshold: 1250,
      desc: 'Phase tiles shift shape (Curve <-> Straight) when adjacent loops dissolve.',
      palette: { primary: '#4338ca', secondary: '#0f766e', bgGlow: 'rgba(67, 56, 202, 0.06)' },
    },
    {
      index: 7,
      name: 'PRISM',
      anomaly: 'Catalyst Relics',
      threshold: 1750,
      desc: 'Closing a loop through a Prism Relic upgrades neighboring conduits.',
      palette: { primary: '#be185d', secondary: '#b45309', bgGlow: 'rgba(190, 24, 93, 0.06)' },
    },
  ];

  const CONVERGENCE_MUTATORS = [
    { name: 'Solar Surge', desc: 'High concentration of Solar Gold conduits across the matrix.', goldBoost: 0.42 },
    { name: 'Twin Resonance', desc: 'Two pairs of Quantum Twins link across the continuum.', extraTwins: 2 },
    { name: 'Binary Horizon', desc: 'Twin Gravity Wells warp the interior matrix.', extraSingularities: 2 },
    { name: 'Lingering Time', desc: 'Temporal Echoes persist for 6 moves instead of 4.', echoLife: 6 },
    { name: 'Hyper-Weave', desc: 'Elevated 4-way Cross and Catalyst manifestation.', crossBoost: 0.18 },
  ];

  const ACHIEVEMENTS = [
    // Loops
    { id: 'first_loop', chain: 'Loops', name: 'First Spark', hint: 'Complete your very first loop.', stat: 'loops', target: 1, unlocks: ['burst'] },
    { id: 'loops_5', chain: 'Loops', name: 'Circuit Builder', hint: 'Complete 5 loops.', stat: 'loops', target: 5, unlocks: ['straight'] },
    { id: 'loops_15', chain: 'Loops', name: 'Loop Technician', hint: 'Complete 15 loops.', stat: 'loops', target: 15, unlocks: ['tee'] },
    { id: 'loops_40', chain: 'Loops', name: 'Loop Architect', hint: 'Complete 40 loops.', stat: 'loops', target: 40, unlocks: ['cross'] },
    { id: 'loops_100', chain: 'Loops', name: 'Loop Engineer', hint: 'Complete 100 loops.', stat: 'loops', target: 100 },
    { id: 'loops_300', chain: 'Loops', name: 'Loop Master', hint: 'Complete 300 loops.', stat: 'loops', target: 300 },
    { id: 'loops_750', chain: 'Loops', name: 'Loop Legend', hint: 'Complete 750 loops.', stat: 'loops', target: 750 },
    { id: 'loops_1500', chain: 'Loops', name: 'Loop Eternal', hint: 'Complete 1,500 loops.', stat: 'loops', target: 1500 },

    // Resonance
    { id: 'res_50', chain: 'Resonance', name: 'Resonant', hint: 'Reach 50 Resonance.', stat: 'resonance', target: 50 },
    { id: 'res_250', chain: 'Resonance', name: 'Charged', hint: 'Reach 250 Resonance.', stat: 'resonance', target: 250, unlocks: ['motes'] },
    { id: 'res_1000', chain: 'Resonance', name: 'Overcharged', hint: 'Reach 1,000 Resonance.', stat: 'resonance', target: 1000 },
    { id: 'res_4000', chain: 'Resonance', name: 'Resonance Surge', hint: 'Reach 4,000 Resonance.', stat: 'resonance', target: 4000 },
    { id: 'res_12000', chain: 'Resonance', name: 'Resonance Ocean', hint: 'Reach 12,000 Resonance.', stat: 'resonance', target: 12000 },
    { id: 'res_25000', chain: 'Resonance', name: 'Aeon Heart', hint: 'Reach 25,000 Resonance.', stat: 'resonance', target: 25000 },
    { id: 'res_40000', chain: 'Resonance', name: 'Infinite Aura', hint: 'Reach 40,000 Resonance.', stat: 'resonance', target: 40000 },
    { id: 'res_80000', chain: 'Resonance', name: 'Cosmic Ocean', hint: 'Reach 80,000 Resonance.', stat: 'resonance', target: 80000 },

    // Long loops
    { id: 'long_5', chain: 'Loops', name: 'Long Line', hint: 'Close a loop of 5+ tiles.', stat: 'longestLoop', target: 5, unlocks: ['pulse'] },
    { id: 'great_ring', chain: 'Loops', name: 'Long Circuit', hint: 'Close a loop of 8+ tiles.', stat: 'longestLoop', target: 8, unlocks: ['ghost', 'popups'] },
    { id: 'grand_circuit', chain: 'Loops', name: 'Grand Circuit', hint: 'Close a loop of 12+ tiles.', stat: 'longestLoop', target: 12 },
    { id: 'long_16', chain: 'Loops', name: 'Colossal Circuit', hint: 'Close a loop of 16+ tiles.', stat: 'longestLoop', target: 16 },
    { id: 'long_20', chain: 'Loops', name: 'Mega Circuit', hint: 'Close a loop of 20+ tiles.', stat: 'longestLoop', target: 20 },
    { id: 'long_24', chain: 'Loops', name: 'Infinity Circuit', hint: 'Close a loop of 24+ tiles.', stat: 'longestLoop', target: 24 },
    { id: 'long_30', chain: 'Loops', name: 'World Ring', hint: 'Close a loop of 30+ tiles.', stat: 'longestLoop', target: 30 },

    // Control / total tiles
    { id: 'tiles_40', chain: 'Control', name: 'Clean Sweep', hint: 'Clear 40 tiles in loops.', stat: 'totalTiles', target: 40 },
    { id: 'tiles_200', chain: 'Control', name: 'Efficient Flow', hint: 'Clear 200 tiles in loops.', stat: 'totalTiles', target: 200 },
    { id: 'tiles_800', chain: 'Control', name: 'Relentless', hint: 'Clear 800 tiles in loops.', stat: 'totalTiles', target: 800 },
    { id: 'tiles_3000', chain: 'Control', name: 'Unstoppable', hint: 'Clear 3,000 tiles in loops.', stat: 'totalTiles', target: 3000 },
    { id: 'tiles_6000', chain: 'Control', name: 'Tireless', hint: 'Clear 6,000 tiles in loops.', stat: 'totalTiles', target: 6000 },
    { id: 'tiles_12000', chain: 'Control', name: 'Void Sweeper', hint: 'Clear 12,000 tiles in loops.', stat: 'totalTiles', target: 12000 },
    { id: 'big_10', chain: 'Control', name: 'Wide Arc', hint: 'Close 10 loops of 10+ tiles.', stat: 'bigLoops', target: 10 },
    { id: 'big_50', chain: 'Control', name: 'Grand Weaver', hint: 'Close 50 loops of 10+ tiles.', stat: 'bigLoops', target: 50 },

    // Technique / special loops
    { id: 'lemniscate', chain: 'Technique', name: 'Figure Eight', hint: 'Complete a double loop (two loops joined) in one move.', stat: 'multiLoops', target: 1 },
    { id: 'multi_10', chain: 'Technique', name: 'Figure Eight ×10', hint: 'Complete 10 double loops.', stat: 'multiLoops', target: 10 },
    { id: 'multi_25', chain: 'Technique', name: 'Double Helix', hint: 'Complete 25 double loops.', stat: 'multiLoops', target: 25 },
    { id: 'gold_1', chain: 'Technique', name: 'Solar Touch', hint: 'Close a loop that uses a Gold conduit.', stat: 'goldLoops', target: 1 },
    { id: 'gold_10', chain: 'Technique', name: 'Solar Mastery', hint: 'Close 10 loops that use Gold conduits.', stat: 'goldLoops', target: 10 },
    { id: 'gold_50', chain: 'Technique', name: 'Solar Zenith', hint: 'Close 50 loops that use Gold conduits.', stat: 'goldLoops', target: 50 },
    { id: 'gold_100', chain: 'Technique', name: 'Gilded Flow', hint: 'Close 100 loops that use Gold conduits.', stat: 'goldLoops', target: 100 },
    { id: 'goldTiles_200', chain: 'Technique', name: 'Golden Reservoir', hint: 'Use 200 Gold conduits inside loops.', stat: 'goldTiles', target: 200 },
    { id: 'containment', chain: 'Technique', name: 'Enclosure', hint: 'Complete a loop that traps at least one tile inside.', stat: 'containmentLoops', target: 1 },
    { id: 'contain_10', chain: 'Technique', name: 'Perimeter Wall', hint: 'Complete 10 loops that trap tiles inside.', stat: 'containmentLoops', target: 10 },
    { id: 'contain_25', chain: 'Technique', name: 'Inner Sanctum', hint: 'Complete 25 loops that trap tiles inside.', stat: 'containmentLoops', target: 25 },
    { id: 'enclosed_100', chain: 'Technique', name: 'Cage of Light', hint: 'Trap 100 tiles inside loops.', stat: 'enclosedTiles', target: 100 },
    { id: 'supernova', chain: 'Technique', name: 'Event Horizon', hint: 'Complete a loop that traps a Gravity Well inside.', stat: 'supernovas', target: 1 },
    { id: 'supernova_5', chain: 'Technique', name: 'Stellar Collapse', hint: 'Trigger 5 Supernovas.', stat: 'supernovas', target: 5 },
    { id: 'supernova_15', chain: 'Technique', name: 'Galaxy Eater', hint: 'Trigger 15 Supernovas.', stat: 'supernovas', target: 15 },
    { id: 'temporal_cascade', chain: 'Technique', name: 'Echo Cascade', hint: 'Complete a loop over a fading Echo trail.', stat: 'echoCascades', target: 1 },
    { id: 'echo_5', chain: 'Technique', name: 'Echo Storm', hint: 'Trigger 5 Echo Cascades.', stat: 'echoCascades', target: 5 },
    { id: 'echo_15', chain: 'Technique', name: 'Echo Choir', hint: 'Trigger 15 Echo Cascades.', stat: 'echoCascades', target: 15 },
    { id: 'fold_space', chain: 'Technique', name: 'Portal Fold', hint: 'Complete a loop through a board edge Portal.', stat: 'portalLoops', target: 1 },
    { id: 'portal_5', chain: 'Technique', name: 'Space Bender', hint: 'Complete 5 Portal loops.', stat: 'portalLoops', target: 5 },
    { id: 'portal_15', chain: 'Technique', name: 'Fold Master', hint: 'Complete 15 Portal loops.', stat: 'portalLoops', target: 15 },
    { id: 'pure_5', chain: 'Technique', name: 'Pure Flow', hint: 'Complete 5 loops made only of Curve tiles.', stat: 'curveLoops', target: 5 },
    { id: 'pure_25', chain: 'Technique', name: 'Curve Purist', hint: 'Complete 25 loops made only of Curve tiles.', stat: 'curveLoops', target: 25 },

    // Dedication
    { id: 'moves_100', chain: 'Dedication', name: 'Persistent', hint: 'Make 100 tile rotations.', stat: 'moves', target: 100 },
    { id: 'moves_500', chain: 'Dedication', name: 'Committed', hint: 'Make 500 tile rotations.', stat: 'moves', target: 500 },
    { id: 'moves_2500', chain: 'Dedication', name: 'Devoted', hint: 'Make 2,500 tile rotations.', stat: 'moves', target: 2500 },
    { id: 'moves_10000', chain: 'Dedication', name: 'Obsessed', hint: 'Make 10,000 tile rotations.', stat: 'moves', target: 10000 },
    { id: 'moves_25000', chain: 'Dedication', name: 'Transcendent', hint: 'Make 25,000 tile rotations.', stat: 'moves', target: 25000 },

    // Continuum / epochs
    { id: 'epoch_2', chain: 'Continuum', name: 'Entangled', hint: 'Reach Epoch 2.', stat: 'epoch', target: 2 },
    { id: 'epoch_4', chain: 'Continuum', name: 'Echoes', hint: 'Reach Epoch 4.', stat: 'epoch', target: 4 },
    { id: 'epoch_6', chain: 'Continuum', name: 'Alchemy', hint: 'Reach Epoch 6.', stat: 'epoch', target: 6 },
    { id: 'epoch_8', chain: 'Continuum', name: 'Convergence', hint: 'Reach Epoch 8.', stat: 'epoch', target: 8 },
    { id: 'epoch_12', chain: 'Continuum', name: 'Deep Continuum', hint: 'Reach Epoch 12.', stat: 'epoch', target: 12 },
    { id: 'epoch_20', chain: 'Continuum', name: 'Beyond Time', hint: 'Reach Epoch 20.', stat: 'epoch', target: 20 },
    { id: 'epoch_30', chain: 'Continuum', name: 'Edge of Aeon', hint: 'Reach Epoch 30.', stat: 'epoch', target: 30 },
  ];

  const DISCOVERIES = ACHIEVEMENTS;

  const ACHIEVEMENT_STATS = {
    loops: (g) => g.loopsClosed,
    resonance: (g) => g.resonance,
    moves: (g) => g.moves,
    longestLoop: (g) => g.longestLoop,
    epoch: (g) => g.epoch,
    totalTiles: (g) => g.counters.totalTiles,
    goldLoops: (g) => g.counters.goldLoops,
    goldTiles: (g) => g.counters.goldTiles,
    multiLoops: (g) => g.counters.multiLoops,
    containmentLoops: (g) => g.counters.containmentLoops,
    enclosedTiles: (g) => g.counters.enclosedTiles,
    supernovas: (g) => g.counters.supernovas,
    echoCascades: (g) => g.counters.echoCascades,
    echoTiles: (g) => g.counters.echoTiles,
    portalLoops: (g) => g.counters.portalLoops,
    curveLoops: (g) => g.counters.curveLoops,
    bigLoops: (g) => g.counters.bigLoops,
  };

  const FEATURE_LABELS = {
    burst: 'Chromatic Tracers',
    ghost: 'Loop Afterimage',
    popups: 'Constellation Stars',
    pulse: 'Speed Layers',
    straight: 'Straight Conduits',
    tee: 'Tee Conduits',
    cross: 'Cross Conduits',
    motes: 'Milestone Motes',
  };

  function makeDefaultCounters() {
    return {
      totalTiles: 0,
      goldLoops: 0,
      goldTiles: 0,
      multiLoops: 0,
      containmentLoops: 0,
      enclosedTiles: 0,
      supernovas: 0,
      echoCascades: 0,
      echoTiles: 0,
      portalLoops: 0,
      curveLoops: 0,
      bigLoops: 0,
      constellationBlooms: 0,
    };
  }

  function computeFeatures(discoveries) {
    const feats = new Set();
    const set = discoveries instanceof Set ? discoveries : new Set(discoveries || []);
    for (const a of ACHIEVEMENTS) {
      if (!set.has(a.id) || !a.unlocks) continue;
      for (const f of a.unlocks) feats.add(f);
    }
    return feats;
  }

  function getEpochThreshold(epochIndex) {
    if (epochIndex < EPOCHS.length) {
      return EPOCHS[epochIndex].threshold;
    }
    let threshold = EPOCHS[EPOCHS.length - 1].threshold;
    for (let i = EPOCHS.length; i <= epochIndex; i++) {
      const step = Math.min(950, 600 + (i - EPOCHS.length) * 100);
      threshold += step;
    }
    return threshold;
  }

  function getEpochMeta(epochIndex) {
    if (epochIndex < EPOCHS.length) {
      return {
        ...EPOCHS[epochIndex],
        mutator: null,
        isConvergence: false,
      };
    }
    const mutIdx = (epochIndex - EPOCHS.length) % CONVERGENCE_MUTATORS.length;
    const mutator = CONVERGENCE_MUTATORS[mutIdx];
    const palettes = [
      { primary: '#1d4ed8', secondary: '#b45309', bgGlow: 'rgba(29, 78, 216, 0.06)' },
      { primary: '#6d28d9', secondary: '#047857', bgGlow: 'rgba(109, 40, 217, 0.06)' },
      { primary: '#be123c', secondary: '#1d4ed8', bgGlow: 'rgba(190, 18, 60, 0.06)' },
      { primary: '#0f766e', secondary: '#be185d', bgGlow: 'rgba(15, 118, 110, 0.06)' },
      { primary: '#b45309', secondary: '#4338ca', bgGlow: 'rgba(180, 83, 9, 0.06)' },
    ];
    return {
      index: epochIndex,
      name: `CONVERGENCE ${toRoman(epochIndex - EPOCHS.length + 1)}`,
      anomaly: mutator.name,
      threshold: getEpochThreshold(epochIndex),
      desc: mutator.desc,
      palette: palettes[mutIdx % palettes.length],
      mutator,
      isConvergence: true,
    };
  }

  function toRoman(num) {
    const map = [
      [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
      [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
      [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
    ];
    let n = Math.max(1, num);
    let out = '';
    for (const [val, sym] of map) {
      while (n >= val) {
        out += sym;
        n -= val;
      }
    }
    return out;
  }

  function getPorts(tile) {
    const base = BASE_PORTS[tile.shape];
    if (!base || base.length === 0) return [];
    return base.map((p) => (p + tile.rot) % 4);
  }

  function hasPort(tile, dir) {
    const base = BASE_PORTS[tile.shape];
    if (!base || base.length === 0) return false;
    const needed = (dir - tile.rot + 4) % 4;
    return base.includes(needed);
  }

  function idxOf(r, c) {
    return r * GRID_SIZE + c;
  }

  function rcOf(idx) {
    return [Math.floor(idx / GRID_SIZE), idx % GRID_SIZE];
  }

  function analyzeBoard(grid, toroidalActive) {
    const total = GRID_SIZE * GRID_SIZE;
    const adj = Array.from({ length: total }, () => []);
    const activeEdges = [];

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const u = idxOf(r, c);
        const tileU = grid[u];
        if (!tileU || tileU.shape === 'SINGULARITY') continue;

        // Check East (1) and South (2) to avoid double counting
        for (const dir of [1, 2]) {
          if (!hasPort(tileU, dir)) continue;
          const d = DIRS[dir];
          let nr = r + d.dr;
          let nc = c + d.dc;
          let isPortal = false;

          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) {
            if (!toroidalActive) continue;
            nr = (nr + GRID_SIZE) % GRID_SIZE;
            nc = (nc + GRID_SIZE) % GRID_SIZE;
            isPortal = true;
          }

          const v = idxOf(nr, nc);
          const tileV = grid[v];
          if (!tileV || tileV.shape === 'SINGULARITY') continue;

          const opp = (dir + 2) % 4;
          if (hasPort(tileV, opp)) {
            const edgeId = activeEdges.length;
            activeEdges.push({ u, v, dir, isPortal, id: edgeId });
            adj[u].push({ to: v, edgeId, isPortal });
            adj[v].push({ to: u, edgeId, isPortal });
          }
        }
      }
    }

    // Connected components of size >= 2 for glowing network preview
    const compId = new Int32Array(total).fill(-1);
    const compSizes = [];
    for (let i = 0; i < total; i++) {
      if (compId[i] !== -1 || adj[i].length === 0) continue;
      const cid = compSizes.length;
      const queue = [i];
      compId[i] = cid;
      let count = 0;
      for (let q = 0; q < queue.length; q++) {
        const curr = queue[q];
        count++;
        for (const edge of adj[curr]) {
          if (compId[edge.to] === -1) {
            compId[edge.to] = cid;
            queue.push(edge.to);
          }
        }
      }
      compSizes.push(count);
    }

    // Step 1: 2-core peeling (iteratively remove degree <= 1)
    const alive = new Uint8Array(total).fill(1);
    const deg = new Int32Array(total);
    const peelQueue = [];
    for (let i = 0; i < total; i++) {
      deg[i] = adj[i].length;
      if (deg[i] <= 1) {
        peelQueue.push(i);
      }
    }

    for (let q = 0; q < peelQueue.length; q++) {
      const u = peelQueue[q];
      if (!alive[u]) continue;
      alive[u] = 0;
      for (const e of adj[u]) {
        if (!alive[e.to]) continue;
        deg[e.to]--;
        if (deg[e.to] <= 1) {
          peelQueue.push(e.to);
        }
      }
    }

    // Step 2: Tarjan's bridge finding on remaining 2-core to exclude barbell bridges
    const tin = new Int32Array(total).fill(-1);
    const low = new Int32Array(total).fill(-1);
    const isBridge = new Uint8Array(activeEdges.length);
    let timer = 0;

    function dfsBridge(u, parentEdgeId) {
      tin[u] = low[u] = timer++;
      for (const e of adj[u]) {
        if (!alive[e.to]) continue;
        if (e.edgeId === parentEdgeId) continue;
        if (tin[e.to] !== -1) {
          low[u] = Math.min(low[u], tin[e.to]);
        } else {
          dfsBridge(e.to, e.edgeId);
          low[u] = Math.min(low[u], low[e.to]);
          if (low[e.to] > tin[u]) {
            isBridge[e.edgeId] = 1;
          }
        }
      }
    }

    for (let i = 0; i < total; i++) {
      if (alive[i] && tin[i] === -1) {
        dfsBridge(i, -1);
      }
    }

    // Collect true cycle edges and cycle vertices
    const cycleEdgeIds = new Set();
    const cycleVertexSet = new Set();
    const cycleAdj = Array.from({ length: total }, () => []);
    let usesPortal = false;

    for (const e of activeEdges) {
      if (alive[e.u] && alive[e.v] && !isBridge[e.id]) {
        cycleEdgeIds.add(e.id);
        cycleVertexSet.add(e.u);
        cycleVertexSet.add(e.v);
        cycleAdj[e.u].push(e.v);
        cycleAdj[e.v].push(e.u);
        if (e.isPortal) usesPortal = true;
      }
    }

    const cycleVertices = Array.from(cycleVertexSet);
    const hasLoop = cycleVertices.length >= 4;

    // Count cyclomatic complexity per cycle component (detect Figure-8 / multi-loops)
    let isMultiLoop = false;
    const cyclePaths = [];
    if (hasLoop) {
      const visitedC = new Set();
      for (const start of cycleVertices) {
        if (visitedC.has(start)) continue;
        const compNodes = [];
        const q = [start];
        visitedC.add(start);
        let degreeSum = 0;
        for (let i = 0; i < q.length; i++) {
          const u = q[i];
          compNodes.push(u);
          degreeSum += cycleAdj[u].length;
          for (const v of cycleAdj[u]) {
            if (!visitedC.has(v)) {
              visitedC.add(v);
              q.push(v);
            }
          }
        }
        const edgeCount = degreeSum / 2;
        const cyclomatic = edgeCount - compNodes.length + 1;
        if (cyclomatic >= 2) {
          isMultiLoop = true;
        }
        // Build an ordered traversal for pulse visual
        cyclePaths.push(buildCycleWalk(start, cycleAdj, compNodes));
      }
    }

    // Step 3: Containment check via border flood-fill
    const enclosedCells = [];
    if (hasLoop) {
      const outside = new Uint8Array(total);
      const bq = [];
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if (r === 0 || r === GRID_SIZE - 1 || c === 0 || c === GRID_SIZE - 1) {
            const idx = idxOf(r, c);
            if (!cycleVertexSet.has(idx) && !outside[idx]) {
              outside[idx] = 1;
              bq.push(idx);
            }
          }
        }
      }
      for (let i = 0; i < bq.length; i++) {
        const curr = bq[i];
        const [r, c] = rcOf(curr);
        for (const d of DIRS) {
          const nr = r + d.dr;
          const nc = c + d.dc;
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
          const nIdx = idxOf(nr, nc);
          if (!cycleVertexSet.has(nIdx) && !outside[nIdx]) {
            outside[nIdx] = 1;
            bq.push(nIdx);
          }
        }
      }
      for (let i = 0; i < total; i++) {
        if (!cycleVertexSet.has(i) && !outside[i]) {
          enclosedCells.push(i);
        }
      }
    }

    return {
      activeEdges,
      adj,
      compId,
      compSizes,
      hasLoop,
      cycleVertices,
      cycleVertexSet,
      cycleEdgeIds,
      cyclePaths,
      isMultiLoop,
      usesPortal,
      enclosedCells,
    };
  }

  function buildCycleWalk(start, cycleAdj, compNodes) {
    // Walk connected cycle nodes in clean DFS order for pulse animation
    const visited = new Set([start]);
    const walk = [start];
    let curr = start;
    while (walk.length < compNodes.length) {
      const neighbors = cycleAdj[curr];
      let next = -1;
      for (const n of neighbors) {
        if (!visited.has(n)) {
          next = n;
          break;
        }
      }
      if (next === -1) {
        // Backtrack to find unvisited node in component
        for (const node of compNodes) {
          if (!visited.has(node)) {
            next = node;
            break;
          }
        }
      }
      if (next === -1) break;
      visited.add(next);
      walk.push(next);
      curr = next;
    }
    return walk;
  }

  class AeonGame {
    constructor(savedState) {
      this.nextTileId = 1;
      this.listeners = [];
      this.boardTier = 0;
      this.beacon = { r: 0, c: 0 };
      if (savedState && this.validateSave(savedState)) {
        this.loadFromSave(savedState);
      } else if (savedState && this.isLegacySave(savedState)) {
        this.loadFromLegacySave(savedState);
      } else {
        this.initNewGame();
      }
    }

    getActiveSize() {
      return BOARD_TIERS[this.boardTier].size;
    }

    validateSave(s) {
      return (
        s &&
        Array.isArray(s.grid) &&
        s.grid.length === GRID_SIZE * GRID_SIZE &&
        typeof s.resonance === 'number' &&
        typeof s.epoch === 'number'
      );
    }

    loadFromSave(s) {
      this.resonance = s.resonance || 0;
      this.loopsClosed = s.loopsClosed || 0;
      this.moves = s.moves || 0;
      this.longestLoop = s.longestLoop || 0;
      this.bestBurst = s.bestBurst || 0;
      this.epoch = s.epoch || 0;
      this.discoveries = new Set(s.discoveries || []);
      this.counters = { ...makeDefaultCounters(), ...(s.counters || {}) };
      this.features = computeFeatures(this.discoveries);
      this.echoes = Array.isArray(s.echoes) ? s.echoes : [];
      this.constellationStars = Array.isArray(s.constellationStars)
        ? s.constellationStars
            .filter((st) => st && Number.isFinite(st.r) && Number.isFinite(st.c))
            .slice(-6)
            .map((st) => ({
              r: Math.max(0, Math.min(GRID_SIZE - 1, Math.round(st.r))),
              c: Math.max(0, Math.min(GRID_SIZE - 1, Math.round(st.c))),
              ttl: Math.max(1, Math.min(CONSTELLATION_TTL, Number(st.ttl) || CONSTELLATION_TTL)),
            }))
        : [];
      this.loopHistory = Array.isArray(s.loopHistory) ? s.loopHistory.slice(-30) : [];
      this.nextTileId = s.nextTileId || 200;
      this.boardTier =
        typeof s.boardTier === 'number'
          ? Math.max(0, Math.min(BOARD_TIERS.length - 1, s.boardTier))
          : tierForDiscoveries(this.discoveries);
      this.grid = s.grid.map((t, i) => ({
        id: t.id || this.nextTileId++,
        r: Math.floor(i / GRID_SIZE),
        c: i % GRID_SIZE,
        shape: t.shape || 'CURVE',
        rot: (t.rot || 0) % 4,
        gold: !!t.gold,
        entangledId: t.entangledId || null,
        morpher: !!t.morpher,
        catalyst: !!t.catalyst,
        age: t.age || 0,
      }));

      // Re-derive any newly tracked achievements from lifetime stats
      this.syncAchievements();
      const derivedTier = tierForDiscoveries(this.discoveries);
      if (derivedTier > this.boardTier) {
        this.boardTier = derivedTier;
        this.fillActiveRegion();
        this.breakInitialLoops();
      }

      const size = this.getActiveSize();
      const o = activeOffset(size);
      this.beacon = { r: o + 2, c: o + 3 };
      this.boardAnalysis = analyzeBoard(this.grid, this.isToroidalActive());
    }

    isLegacySave(s) {
      return s && Array.isArray(s.grid) && s.grid.length === BASE_SIZE * BASE_SIZE;
    }

    loadFromLegacySave(s) {
      this.resonance = s.resonance || 0;
      this.loopsClosed = s.loopsClosed || 0;
      this.moves = s.moves || 0;
      this.longestLoop = s.longestLoop || 0;
      this.bestBurst = s.bestBurst || 0;
      this.epoch = s.epoch || 0;
      this.discoveries = new Set(s.discoveries || []);
      this.counters = makeDefaultCounters();
      this.features = computeFeatures(this.discoveries);
      this.echoes = Array.isArray(s.echoes) ? s.echoes : [];
      this.constellationStars = [];
      this.loopHistory = [];
      this.nextTileId = s.nextTileId || 200;

      const legacySize = BASE_SIZE;
      const o = activeOffset(legacySize);
      const full = new Array(GRID_SIZE * GRID_SIZE);
      let maxId = this.nextTileId;
      for (let i = 0; i < legacySize * legacySize; i++) {
        const t = s.grid[i] || {};
        const r = o + Math.floor(i / legacySize);
        const c = o + (i % legacySize);
        const id = t.id || this.nextTileId++;
        if (id > maxId) maxId = id;
        full[idxOf(r, c)] = {
          id,
          r,
          c,
          shape: t.shape || 'CURVE',
          rot: (t.rot || 0) % 4,
          gold: !!t.gold,
          entangledId: t.entangledId || null,
          morpher: !!t.morpher,
          catalyst: !!t.catalyst,
          age: t.age || 0,
        };
      }
      this.nextTileId = maxId + 1;
      for (let i = 0; i < full.length; i++) {
        if (!full[i]) {
          full[i] = this.makeLockedTile(Math.floor(i / GRID_SIZE), i % GRID_SIZE);
        }
      }
      this.grid = full;

      // Re-derive achievements and matching board tier from the migrated save
      this.syncAchievements();
      this.boardTier = tierForDiscoveries(this.discoveries);
      this.fillActiveRegion();
      this.breakInitialLoops();
      const size = this.getActiveSize();
      const ao = activeOffset(size);
      this.beacon = { r: ao + 2, c: ao + 3 };
      this.boardAnalysis = analyzeBoard(this.grid, this.isToroidalActive());
    }

    fillActiveRegion() {
      const size = this.getActiveSize();
      const o = activeOffset(size);
      for (let r = o; r < o + size; r++) {
        for (let c = o; c < o + size; c++) {
          const idx = idxOf(r, c);
          if (!this.grid[idx] || this.grid[idx].shape === 'LOCKED') {
            this.grid[idx] = this.makeRandomTile(r, c);
          }
        }
      }
    }

    makeLockedTile(r, c) {
      return {
        id: this.nextTileId++,
        r,
        c,
        shape: 'LOCKED',
        rot: 0,
        gold: false,
        entangledId: null,
        morpher: false,
        catalyst: false,
        age: 0,
      };
    }

    unlockNextTier() {
      if (this.boardTier >= BOARD_TIERS.length - 1) return false;
      this.boardTier++;
      this.fillActiveRegion();
      this.breakInitialLoops();
      return true;
    }

    maybeUnlockBoard() {
      let expanded = false;
      while (
        this.boardTier < BOARD_TIERS.length - 1 &&
        this.discoveries.has(BOARD_TIERS[this.boardTier + 1].unlockId)
      ) {
        if (!this.unlockNextTier()) break;
        expanded = true;
      }
      return expanded;
    }

    getNextBoardTier() {
      if (this.boardTier >= BOARD_TIERS.length - 1) return null;
      const tier = BOARD_TIERS[this.boardTier + 1];
      const achievement = ACHIEVEMENTS.find((a) => a.id === tier.unlockId) || null;
      return { size: tier.size, unlockId: tier.unlockId, achievement };
    }

    hasFeature(key) {
      return !!this.features && this.features.has(key);
    }

    getAchievementValue(a) {
      const fn = ACHIEVEMENT_STATS[a.stat];
      return fn ? fn(this) : 0;
    }

    getAchievementProgress(a) {
      const raw = this.getAchievementValue(a);
      const unlocked = this.discoveries.has(a.id);
      if (unlocked) {
        return { value: a.target, raw, target: a.target, pct: 1, unlocked: true };
      }
      const value = Math.max(0, Math.min(a.target, raw));
      return {
        value,
        raw,
        target: a.target,
        pct: a.target > 0 ? value / a.target : 1,
        unlocked: false,
      };
    }

    syncAchievements() {
      if (!this.counters) this.counters = makeDefaultCounters();
      const newly = [];
      for (const a of ACHIEVEMENTS) {
        if (this.discoveries.has(a.id)) continue;
        if (this.getAchievementValue(a) >= a.target) {
          this.discoveries.add(a.id);
          newly.push(a);
        }
      }
      this.features = computeFeatures(this.discoveries);
      return newly;
    }

    serialize() {
      return {
        resonance: this.resonance,
        loopsClosed: this.loopsClosed,
        moves: this.moves,
        longestLoop: this.longestLoop,
        bestBurst: this.bestBurst,
        epoch: this.epoch,
        boardTier: this.boardTier,
        discoveries: Array.from(this.discoveries),
        counters: { ...this.counters },
        loopHistory: this.loopHistory,
        echoes: this.echoes,
        constellationStars: (this.constellationStars || []).map((st) => ({ r: st.r, c: st.c, ttl: st.ttl })),
        nextTileId: this.nextTileId,
        grid: this.grid.map((t) => ({
          id: t.id,
          shape: t.shape,
          rot: t.rot,
          gold: t.gold,
          entangledId: t.entangledId,
          morpher: t.morpher,
          catalyst: t.catalyst,
          age: t.age,
        })),
      };
    }

    initNewGame() {
      this.resonance = 0;
      this.loopsClosed = 0;
      this.moves = 0;
      this.longestLoop = 0;
      this.bestBurst = 0;
      this.epoch = 0;
      this.boardTier = 0;
      this.discoveries = new Set();
      this.counters = makeDefaultCounters();
      this.features = new Set();
      this.echoes = []; // { cells: number[], ttl: number }
      this.constellationStars = []; // { r, c, ttl } fading loop-centroid stars
      this.loopHistory = []; // { length, gained, epoch }
      this.nextTileId = 1;
      this.grid = new Array(GRID_SIZE * GRID_SIZE);

      const size = this.getActiveSize();
      const o = activeOffset(size);
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const idx = idxOf(r, c);
          const inRegion = r >= o && r < o + size && c >= o && c < o + size;
          this.grid[idx] = inRegion
            ? this.makeRandomTile(r, c, { forceEpoch: 0 })
            : this.makeLockedTile(r, c);
        }
      }

      // Break any accidental loops first
      this.breakInitialLoops();

      // Plant a welcoming 1-click 2x2 starter loop inside the active region.
      // CURVE base ports are N(0)-E(1):
      //   rot 1 => E-S (top-left)
      //   rot 1 => S-W after 1 CW click (top-right)
      //   rot 3 => W-N (bottom-right)
      //   rot 0 => N-E (bottom-left)
      // (top-right is stored at rot 1 so a single CW click makes it rot 2)
      this.setStarterCorner(o + 2, o + 2, 1);
      this.setStarterCorner(o + 2, o + 3, 1); // 1 CW click closes the loop
      this.setStarterCorner(o + 3, o + 3, 3);
      this.setStarterCorner(o + 3, o + 2, 0);
      this.beacon = { r: o + 2, c: o + 3 };

      // Ensure planting the starter didn't accidentally close a loop already
      this.boardAnalysis = analyzeBoard(this.grid, false);
      if (this.boardAnalysis.hasLoop) {
        this.breakInitialLoops([
          idxOf(o + 2, o + 2),
          idxOf(o + 2, o + 3),
          idxOf(o + 3, o + 3),
          idxOf(o + 3, o + 2),
        ]);
        this.boardAnalysis = analyzeBoard(this.grid, false);
      }
    }

    setStarterCorner(r, c, rot) {
      const idx = idxOf(r, c);
      this.grid[idx] = {
        id: this.nextTileId++,
        r,
        c,
        shape: 'CURVE',
        rot,
        gold: false,
        entangledId: null,
        morpher: false,
        catalyst: false,
        age: 0,
      };
    }

    breakInitialLoops(protectedSet = []) {
      const prot = new Set(protectedSet);
      for (let attempt = 0; attempt < 40; attempt++) {
        const analysis = analyzeBoard(this.grid, this.isToroidalActive());
        if (!analysis.hasLoop) break;
        for (const v of analysis.cycleVertices) {
          if (prot.has(v)) continue;
          const tile = this.grid[v];
          if (tile.shape === 'CROSS') {
            tile.shape = 'CURVE';
          }
          tile.rot = (tile.rot + 1) % 4;
          break;
        }
      }
    }

    isToroidalActive() {
      return this.epoch >= 5;
    }

    getCurrentMeta() {
      return getEpochMeta(this.epoch);
    }

    getNextMilestoneThreshold() {
      return getEpochThreshold(this.epoch + 1);
    }

    getPrevMilestoneThreshold() {
      return getEpochThreshold(this.epoch);
    }

    makeRandomTile(r, c, opts = {}) {
      const ep = opts.forceEpoch !== undefined ? opts.forceEpoch : this.epoch;
      const meta = getEpochMeta(ep);
      const mut = meta.mutator || {};

      // Count current turning tiles to guarantee plenty of loops remain possible
      let straightCount = 0;
      for (const t of this.grid) {
        if (t && t.shape === 'STRAIGHT') straightCount++;
      }

      const roll = Math.random();
      const canCross = this.hasFeature('cross');
      const canTee = this.hasFeature('tee');
      const canStraight = this.hasFeature('straight');
      const crossRate = canCross ? 0.09 + (mut.crossBoost || 0) : 0;
      const teeRate = canTee ? 0.28 : 0;
      const straightRate = canStraight ? (straightCount >= 8 ? 0.03 : 0.14) : 0;

      let shape = 'CURVE';
      if (roll < crossRate) shape = 'CROSS';
      else if (roll < crossRate + teeRate) shape = 'TEE';
      else if (roll < crossRate + teeRate + straightRate) shape = 'STRAIGHT';
      else shape = 'CURVE';

      const goldRate = ep >= 1 ? (mut.goldBoost || 0.20) : 0;
      const morpherRate = ep >= 6 ? 0.14 : 0;
      const catalystRate = ep >= 7 ? 0.10 : 0;

      const gold = Math.random() < goldRate;
      const morpher = !gold && (shape === 'CURVE' || shape === 'STRAIGHT') && Math.random() < morpherRate;
      const catalyst = !gold && !morpher && shape !== 'STRAIGHT' && Math.random() < catalystRate;

      return {
        id: this.nextTileId++,
        r,
        c,
        shape,
        rot: Math.floor(Math.random() * 4),
        gold,
        entangledId: null,
        morpher,
        catalyst,
        age: 0,
      };
    }

    rotateTile(r, c, dir = 1) {
      if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return null;
      const idx = idxOf(r, c);
      const tile = this.grid[idx];
      if (!tile || tile.shape === 'SINGULARITY' || tile.shape === 'LOCKED') {
        return { blocked: true, idx };
      }

      const rotatedTiles = [];
      const applyRot = (t) => {
        t.rot = (t.rot + dir + 4) % 4;
        t.age = 0;
        rotatedTiles.push({ id: t.id, r: t.r, c: t.c, rot: t.rot, dir });
      };

      applyRot(tile);

      // Entanglement twin rotation
      if (tile.entangledId) {
        const twin = this.grid.find((t) => t && t.id === tile.entangledId);
        if (twin && twin.shape !== 'SINGULARITY') {
          applyRot(twin);
        }
      }

      this.moves++;
      for (const t of this.grid) {
        if (t) t.age++;
      }

      // Tick temporal echoes
      if (this.echoes.length > 0) {
        for (const e of this.echoes) e.ttl--;
        this.echoes = this.echoes.filter((e) => e.ttl > 0);
      }

      // Tick constellation stars (they linger for a few moves)
      if (this.constellationStars && this.constellationStars.length > 0) {
        for (const st of this.constellationStars) st.ttl--;
        this.constellationStars = this.constellationStars.filter((st) => st.ttl > 0);
      }

      const analysis = analyzeBoard(this.grid, this.isToroidalActive());
      this.boardAnalysis = analysis;

      if (!analysis.hasLoop) {
        return {
          blocked: false,
          rotatedTiles,
          loopClosed: false,
          analysis,
        };
      }

      // --- LOOP CLOSED! Resolve scoring, anomalies, discoveries, and respawn ---
      const resolution = this.resolveClosedLoop(analysis, rotatedTiles);
      return {
        blocked: false,
        rotatedTiles,
        loopClosed: true,
        ...resolution,
      };
    }

    recordConstellation(cycleIndices, clearedSet) {
      if (!this.hasFeature('popups')) return { star: null, bloom: null };
      if (!cycleIndices || cycleIndices.length === 0) return { star: null, bloom: null };
      let sr = 0;
      let sc = 0;
      for (const idx of cycleIndices) {
        const [r, c] = rcOf(idx);
        sr += r;
        sc += c;
      }
      const star = {
        r: Math.round(sr / cycleIndices.length),
        c: Math.round(sc / cycleIndices.length),
        ttl: CONSTELLATION_TTL,
      };
      const near = this.constellationStars.filter(
        (st) => Math.max(Math.abs(st.r - star.r), Math.abs(st.c - star.c)) <= CONSTELLATION_LINK_RANGE
      );
      let bloom = null;
      if (near.length >= 2) {
        const linked = near.slice(0, 2);
        const bonus = 20 + linked.length * 8;
        const candidates = this.grid.filter((t) => {
          if (!t || t.shape === 'LOCKED' || t.shape === 'SINGULARITY' || t.gold) return false;
          if (clearedSet && clearedSet.has(idxOf(t.r, t.c))) return false;
          return Math.max(Math.abs(t.r - star.r), Math.abs(t.c - star.c)) <= CONSTELLATION_LINK_RANGE + 1;
        });
        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          pick.gold = true;
        }
        this.constellationStars = this.constellationStars.filter((st) => !linked.includes(st));
        this.counters.constellationBlooms++;
        bloom = { r: star.r, c: star.c, bonus, linked: linked.length };
      }
      this.constellationStars.push(star);
      if (this.constellationStars.length > 6) this.constellationStars.shift();
      return { star, bloom };
    }

    resolveClosedLoop(analysis, rotatedTiles) {
      const cycleIndices = analysis.cycleVertices;
      const clearedSet = new Set(cycleIndices);
      const clearedSnapshot = cycleIndices.map((idx) => ({ ...this.grid[idx], idx }));

      // Check Gold Overdrive
      let goldCount = 0;
      let catalystTriggers = [];
      for (const idx of cycleIndices) {
        const t = this.grid[idx];
        if (t.gold) goldCount++;
        if (t.catalyst) catalystTriggers.push(idx);
      }

      // Check Singularity Containment
      const harvestedSingularities = [];
      for (const encIdx of analysis.enclosedCells) {
        if (this.grid[encIdx].shape === 'SINGULARITY') {
          harvestedSingularities.push(encIdx);
        }
      }

      // Check Temporal Echo overlap
      let echoOverlapCount = 0;
      if (this.echoes.length > 0) {
        const echoCells = new Set();
        for (const e of this.echoes) {
          for (const ci of e.cells) echoCells.add(ci);
        }
        for (const ci of cycleIndices) {
          if (echoCells.has(ci)) echoOverlapCount++;
        }
      }

      // Score formula
      const length = cycleIndices.length;
      let basePoints = Math.round(length * 3 + Math.max(0, length - 4) * 2.5);
      let multiplier = 1;
      const tags = [];

      if (goldCount > 0) {
        multiplier *= 2;
        tags.push(`SOLAR GOLD x2`);
      }
      if (analysis.isMultiLoop) {
        basePoints += 18;
        tags.push('LEMNISCATE +18');
      }
      if (echoOverlapCount > 0) {
        basePoints += 16 + echoOverlapCount * 2;
        tags.push('ECHO CASCADE');
      }
      if (harvestedSingularities.length > 0) {
        basePoints += 40 * harvestedSingularities.length;
        tags.push('SUPERNOVA!');
      }
      if (analysis.usesPortal) {
        basePoints += 12;
        tags.push('PORTAL FOLD +12');
      }
      if (analysis.enclosedCells.length > 0 && harvestedSingularities.length === 0) {
        basePoints += 8 * analysis.enclosedCells.length;
        tags.push('CONTAINMENT');
      }

      const constellation = this.recordConstellation(cycleIndices, clearedSet);
      if (constellation.bloom) {
        tags.push('CONSTELLATION');
      }

      const gained = Math.round(basePoints * multiplier) + (constellation.bloom ? constellation.bloom.bonus : 0);
      this.resonance += gained;
      this.loopsClosed++;
      if (length > this.longestLoop) this.longestLoop = length;
      if (gained > this.bestBurst) this.bestBurst = gained;

      // Lifetime counters for achievements and long-term progression
      this.counters.totalTiles += length;
      this.counters.goldTiles += goldCount;
      this.counters.enclosedTiles += analysis.enclosedCells.length;
      this.counters.echoTiles += echoOverlapCount;
      if (length >= 10) this.counters.bigLoops++;
      if (goldCount > 0) this.counters.goldLoops++;
      if (analysis.isMultiLoop) this.counters.multiLoops++;
      if (analysis.enclosedCells.length > 0) this.counters.containmentLoops++;
      if (harvestedSingularities.length > 0) this.counters.supernovas++;
      if (echoOverlapCount > 0) this.counters.echoCascades++;
      if (analysis.usesPortal) this.counters.portalLoops++;
      if (cycleIndices.every((i) => this.grid[i].shape === 'CURVE')) this.counters.curveLoops++;

      // Check Epoch advancement
      const unlockedEpochs = [];
      while (this.resonance >= this.getNextMilestoneThreshold()) {
        this.epoch++;
        unlockedEpochs.push(this.getCurrentMeta());
      }

      // Record recent loop telemetry for the analytics dashboard
      this.loopHistory.push({ length, gained, epoch: this.epoch });
      if (this.loopHistory.length > 30) this.loopHistory.shift();

      // Unlock any achievements whose goals are now met
      const newAchievements = this.syncAchievements();
      const newFeatures = [];
      for (const a of newAchievements) {
        for (const f of a.unlocks || []) {
          if (!newFeatures.includes(f)) newFeatures.push(f);
        }
      }

      // Record Echo if Epoch >= 4 (so unlocking Epoch 4 immediately manifests an Echo)
      if (this.epoch >= 4) {
        const meta = this.getCurrentMeta();
        const echoLife = (meta.mutator && meta.mutator.echoLife) || 4;
        this.echoes.push({ cells: [...cycleIndices], ttl: echoLife });
        if (this.echoes.length > 2) this.echoes.shift();
      }

      // Break entanglement links on cleared tiles
      for (const idx of cycleIndices) {
        const t = this.grid[idx];
        if (t.entangledId) {
          const partner = this.grid.find((p) => p && p.id === t.entangledId);
          if (partner) partner.entangledId = null;
        }
      }

      // Phase Morphers adjacent to cleared loop shift shape
      const morphedCells = [];
      if (this.epoch >= 6) {
        for (let i = 0; i < this.grid.length; i++) {
          if (clearedSet.has(i)) continue;
          const t = this.grid[i];
          if (!t || !t.morpher) continue;
          const isAdj = DIRS.some((d) => {
            const nr = t.r + d.dr;
            const nc = t.c + d.dc;
            if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) return false;
            return clearedSet.has(idxOf(nr, nc));
          });
          if (isAdj) {
            t.shape = t.shape === 'CURVE' ? 'STRAIGHT' : 'CURVE';
            morphedCells.push(i);
          }
        }
      }

      // Catalyst Prism upgrades adjacent surviving tiles
      const upgradedCells = [];
      for (const cIdx of catalystTriggers) {
        const [cr, cc] = rcOf(cIdx);
        for (const d of DIRS) {
          const nr = cr + d.dr;
          const nc = cc + d.dc;
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
          const nIdx = idxOf(nr, nc);
          if (clearedSet.has(nIdx)) continue;
          const nt = this.grid[nIdx];
          if (nt && nt.shape !== 'SINGULARITY' && nt.shape !== 'CROSS') {
            nt.shape = nt.shape === 'TEE' ? 'CROSS' : 'TEE';
            upgradedCells.push(nIdx);
            if (upgradedCells.length >= 2) break;
          }
        }
      }

      // Replace cleared cells AND harvested singularities
      const respawnIndices = [...cycleIndices, ...harvestedSingularities];
      const respawnSet = new Set(respawnIndices);

      for (const idx of respawnIndices) {
        const [r, c] = rcOf(idx);
        this.grid[idx] = this.makeRandomTile(r, c);
      }

      // Maintain Epoch phenomena quotas on the live board
      this.maintainEpochPhenomena(respawnSet);
      if (unlockedEpochs.length > 0) {
        this.manifestNewlyUnlockedEpochs(unlockedEpochs, respawnSet);
      }

      // Expand the playable matrix when enough achievements are unlocked
      const boardExpanded = this.maybeUnlockBoard();

      // Ensure freshly spawned tiles do not immediately auto-close a loop without player input
      this.preventImmediateSpawnLoop(respawnIndices);

      // Ensure board stays deadlock-free (never runs out of turning tiles)
      this.ensureSolvability();

      this.boardAnalysis = analyzeBoard(this.grid, this.isToroidalActive());

      return {
        gained,
        tags,
        clearedCells: clearedSnapshot,
        harvestedSingularities,
        cyclePaths: analysis.cyclePaths,
        morphedCells,
        upgradedCells,
        respawnIndices,
        newAchievements,
        newFeatures,
        unlockedEpochs,
        boardExpanded,
        boardTier: this.boardTier,
        boardSize: this.getActiveSize(),
        constellationBloom: constellation.bloom,
        analysis: this.boardAnalysis,
      };
    }

    maintainEpochPhenomena(recentlySpawnedSet) {
      const meta = this.getCurrentMeta();
      const mut = meta.mutator || {};

      // Epoch 2+: Maintain Quantum Entangled twins
      if (this.epoch >= 2) {
        const targetPairs = mut.extraTwins || 1;
        const currentPairs = this.grid.filter((t) => t.entangledId !== null).length / 2;
        if (currentPairs < targetPairs) {
          const candidates = this.grid.filter(
            (t) =>
              t.shape !== 'SINGULARITY' &&
              t.shape !== 'CROSS' &&
              t.shape !== 'LOCKED' &&
              !t.entangledId
          );
          if (candidates.length >= 2) {
            // Prefer newly spawned tiles if available
            candidates.sort((a, b) => {
              const aNew = recentlySpawnedSet.has(idxOf(a.r, a.c)) ? 0 : 1;
              const bNew = recentlySpawnedSet.has(idxOf(b.r, b.c)) ? 0 : 1;
              return aNew - bNew;
            });
            const a = candidates[0];
            // Pick a partner at least Manhattan distance 3 away so twins don't lock the same 2x2 loop
            const b =
              candidates.slice(1).find((t) => Math.abs(t.r - a.r) + Math.abs(t.c - a.c) >= 3) ||
              candidates.slice(1).find((t) => Math.abs(t.r - a.r) + Math.abs(t.c - a.c) >= 2) ||
              candidates[1];
            a.entangledId = b.id;
            b.entangledId = a.id;
          }
        }
      }

      // Epoch 3+: Maintain Gravity Well Singularity on interior cells (1..4, 1..4)
      if (this.epoch >= 3) {
        const targetSing = mut.extraSingularities || 1;
        const currentSing = this.grid.filter((t) => t.shape === 'SINGULARITY').length;
        if (currentSing < targetSing) {
          const interiorCandidates = [];
          for (let r = 1; r <= GRID_SIZE - 2; r++) {
            for (let c = 1; c <= GRID_SIZE - 2; c++) {
              const idx = idxOf(r, c);
              const t = this.grid[idx];
              if (t.shape !== 'SINGULARITY' && t.shape !== 'LOCKED' && !t.entangledId) {
                interiorCandidates.push({ idx, isNew: recentlySpawnedSet.has(idx) });
              }
            }
          }
          if (interiorCandidates.length > 0) {
            interiorCandidates.sort((a, b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0));
            const pick = interiorCandidates[Math.floor(Math.random() * Math.min(4, interiorCandidates.length))];
            const [sr, sc] = rcOf(pick.idx);
            this.grid[pick.idx] = {
              id: this.nextTileId++,
              r: sr,
              c: sc,
              shape: 'SINGULARITY',
              rot: 0,
              gold: false,
              entangledId: null,
              morpher: false,
              catalyst: false,
              age: 0,
            };
          }
        }
      }
    }

    manifestNewlyUnlockedEpochs(unlockedEpochs, respawnSet) {
      const pickCandidates = () =>
        this.grid
          .filter(
            (t) =>
              t &&
              t.shape !== 'SINGULARITY' &&
              t.shape !== 'LOCKED' &&
              !t.gold &&
              !t.morpher &&
              !t.catalyst
          )
          .sort((a, b) => (respawnSet.has(idxOf(a.r, a.c)) ? 0 : 1) - (respawnSet.has(idxOf(b.r, b.c)) ? 0 : 1));

      for (const epMeta of unlockedEpochs) {
        if (epMeta.index === 1) {
          const candidates = pickCandidates();
          for (let i = 0; i < Math.min(3, candidates.length); i++) {
            candidates[i].gold = true;
          }
        } else if (epMeta.index === 6) {
          const candidates = pickCandidates().filter((t) => t.shape === 'CURVE' || t.shape === 'STRAIGHT');
          for (let i = 0; i < Math.min(2, candidates.length); i++) {
            candidates[i].morpher = true;
          }
        } else if (epMeta.index === 7) {
          const candidates = pickCandidates().filter((t) => t.shape !== 'STRAIGHT');
          for (let i = 0; i < Math.min(2, candidates.length); i++) {
            candidates[i].catalyst = true;
          }
        }
      }
    }

    preventImmediateSpawnLoop(respawnIndices) {
      const respawnSet = new Set(respawnIndices);
      const toroidal = this.isToroidalActive();
      for (let pass = 0; pass < 16; pass++) {
        const check = analyzeBoard(this.grid, toroidal);
        if (!check.hasLoop) break;
        // Find a tile in the accidental loop that was just spawned (or any non-singularity)
        let targetIdx = check.cycleVertices.find((v) => respawnSet.has(v));
        if (targetIdx === undefined) targetIdx = check.cycleVertices[0];
        const t = this.grid[targetIdx];
        if (!t || t.shape === 'SINGULARITY') break;
        if (t.shape === 'CROSS') {
          t.shape = 'CURVE';
        }
        t.rot = (t.rot + 1) % 4;
      }
    }

    ensureSolvability() {
      // Guarantee at least 26 turning tiles (CURVE/TEE/CROSS) on board so loops are always abundant
      let turning = 0;
      const straights = [];
      for (let i = 0; i < this.grid.length; i++) {
        const t = this.grid[i];
        if (t.shape === 'STRAIGHT') straights.push(t);
        else if (t.shape !== 'SINGULARITY' && t.shape !== 'LOCKED') turning++;
      }
      const convertShape = this.hasFeature('tee') ? 'TEE' : 'CURVE';
      while (turning < 26 && straights.length > 0) {
        const pick = straights.pop();
        pick.shape = convertShape;
        turning++;
      }
    }
  }

  return {
    GRID_SIZE,
    BASE_SIZE,
    BOARD_TIERS,
    STORAGE_KEY,
    DIRS,
    EPOCHS,
    DISCOVERIES,
    ACHIEVEMENTS,
    ACHIEVEMENT_STATS,
    FEATURE_LABELS,
    AeonGame,
    analyzeBoard,
    getPorts,
    hasPort,
    getEpochMeta,
    getEpochThreshold,
    activeOffset,
    tierForDiscoveries,
    idxOf,
    rcOf,
  };
});
