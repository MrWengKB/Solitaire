/**
 * Lightweight Web Audio API sound synthesizer (matching 13Points).
 */

class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone({ freq = 440, endFreq = null, duration = 0.08, type = 'sine', gain = 0.12, delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  select() {
    this.playTone({ freq: 520, endFreq: 600, duration: 0.05, type: 'triangle', gain: 0.07 });
  }

  place() {
    this.playTone({ freq: 300, endFreq: 380, duration: 0.06, type: 'triangle', gain: 0.09 });
  }

  flip() {
    this.playTone({ freq: 340, endFreq: 560, duration: 0.07, type: 'sine', gain: 0.09 });
  }

  draw() {
    this.playTone({ freq: 280, endFreq: 420, duration: 0.055, type: 'triangle', gain: 0.08 });
  }

  recycle() {
    this.playTone({ freq: 360, endFreq: 540, duration: 0.08, type: 'sine', gain: 0.09, delay: 0 });
    this.playTone({ freq: 480, endFreq: 700, duration: 0.09, type: 'sine', gain: 0.09, delay: 0.07 });
  }

  foundation(rank = 1) {
    const base = 440 + Math.min(13, Math.max(1, rank)) * 32;
    this.playTone({ freq: base, duration: 0.08, type: 'sine', gain: 0.1, delay: 0 });
    this.playTone({ freq: base * 1.25, duration: 0.11, type: 'sine', gain: 0.1, delay: 0.045 });
  }

  invalid() {
    this.playTone({ freq: 220, endFreq: 165, duration: 0.11, type: 'sawtooth', gain: 0.06 });
  }

  undo() {
    this.playTone({ freq: 440, endFreq: 330, duration: 0.07, type: 'triangle', gain: 0.08 });
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone({ freq: f, duration: 0.2, type: 'triangle', gain: 0.12, delay: i * 0.09 });
    });
  }
}

export const sound = new SoundManager();
