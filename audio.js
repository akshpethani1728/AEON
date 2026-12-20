(function (root) {
  'use strict';

  const PENTATONIC_HZ = [
    523.25, // C5
    587.33, // D5
    659.25, // E5
    783.99, // G5
    880.00, // A5
    1046.50, // C6
    1174.66, // D6
    1318.51, // E6
    1567.98, // G6
    1760.00, // A6
  ];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem('aeon_muted') === '1';
      } catch (_) {}
    }

    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.muted = !!muted;
      try {
        localStorage.setItem('aeon_muted', this.muted ? '1' : '0');
      } catch (_) {}
      if (!this.muted) this.unlock();
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    playRotate(networkDegree = 0) {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      const baseFreq = 280 + Math.min(networkDegree, 4) * 45 + (Math.random() * 14 - 7);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.045);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    }

    playBlocked() {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.09);

      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.1);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    }

    playLoopClosed(length, isGold = false, isSupernova = false) {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const steps = Math.min(Math.max(length, 4), 10);
      const stepDelay = 0.042;

      for (let i = 0; i < steps; i++) {
        const freq = PENTATONIC_HZ[i % PENTATONIC_HZ.length] * (isGold ? 1.12246 : 1); // subtle whole-tone lift on Gold
        const t = now + i * stepDelay;
        this._tone(freq, t, 0.24, 'sine', 0.065);
      }

      // Warm sub-bass root
      this._tone(isSupernova ? 110 : 130.81, now, 0.45, 'triangle', 0.075);

      if (isSupernova) {
        this._tone(659.25, now + 0.12, 0.55, 'sine', 0.07);
        this._tone(987.77, now + 0.18, 0.6, 'sine', 0.06);
      }
    }

    playDiscovery() {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const notes = [587.33, 880.0, 1174.66];
      notes.forEach((hz, idx) => {
        this._tone(hz, now + idx * 0.07, 0.42, 'sine', 0.055);
      });
    }

    playEpochAwakened() {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      this._tone(130.81, now, 0.9, 'triangle', 0.09);
      const chord = [261.63, 392.0, 523.25, 659.25, 783.99];
      chord.forEach((hz, i) => {
        this._tone(hz, now + 0.06 + i * 0.08, 0.7, 'sine', 0.06);
      });
    }

    _tone(freq, startTime, duration, type, peakGain) {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.0005, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }
  }

  root.AeonAudio = new SoundEngine();
})(window);
