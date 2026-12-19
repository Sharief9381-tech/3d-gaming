class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  createNoiseBuffer() {
    const length = this.ctx.sampleRate * 1.4;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  setMuted(m) {
    this.muted = m;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playShot(weaponType, distScale = 1) {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    if (distScale <= 0.04) return;
    const t = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0, distScale));

    // Primary blast + subtle city canyon slapback echo
    const fireNoise = (delay, freq, q, dur, amp, type = 'bandpass') => {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.setValueAtTime(freq, t + delay);
      filter.Q.value = q;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(amp * vol, t + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, t + delay + dur);
      noise.connect(filter).connect(gain).connect(this.ctx.destination);
      noise.start(t + delay);
      noise.stop(t + delay + dur + 0.02);
    };

    if (weaponType === 'shotgun') {
      fireNoise(0, 1450, 0.5, 0.28, 0.5, 'lowpass');
      fireNoise(0.11, 720, 0.7, 0.24, 0.14, 'lowpass');
      this.playTone(135, 38, 0.22, 0.38 * vol, 'triangle');
    } else if (weaponType === 'sniper') {
      fireNoise(0, 1650, 0.55, 0.36, 0.52, 'bandpass');
      fireNoise(0.14, 900, 0.7, 0.42, 0.18, 'lowpass');
      this.playTone(210, 34, 0.34, 0.42 * vol, 'sawtooth');
    } else if (weaponType === 'smg') {
      fireNoise(0, 2250, 1.0, 0.075, 0.26, 'bandpass');
      fireNoise(0.07, 1100, 0.9, 0.08, 0.06, 'lowpass');
      this.playTone(280, 105, 0.055, 0.15 * vol, 'square');
    } else if (weaponType === 'pistol') {
      fireNoise(0, 1850, 1.05, 0.095, 0.24, 'bandpass');
      this.playTone(255, 92, 0.065, 0.13 * vol, 'triangle');
    } else {
      // M4A1 crisp supersonic crack + urban echo
      fireNoise(0, 1750, 0.78, 0.13, 0.34, 'bandpass');
      fireNoise(0.09, 860, 0.85, 0.18, 0.09, 'lowpass');
      this.playTone(220, 68, 0.1, 0.22 * vol, 'sawtooth');
    }
  }

  playTone(f0, f1, dur, vol = 0.15, type = 'sine', delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  playHit(isHeadshot = false) {
    if (isHeadshot) {
      this.playTone(1380, 1840, 0.08, 0.2, 'triangle', 0);
      this.playTone(2180, 1700, 0.12, 0.16, 'sine', 0.02);
    } else {
      this.playTone(880, 410, 0.045, 0.12, 'triangle');
    }
  }

  playKill() {
    this.playTone(523, 659, 0.1, 0.18, 'triangle', 0);
    this.playTone(659, 880, 0.14, 0.2, 'triangle', 0.08);
    this.playTone(1046, 1318, 0.22, 0.18, 'sine', 0.16);
  }

  playHurt() {
    this.playTone(155, 68, 0.15, 0.24, 'sawtooth');
  }

  playReload() {
    this.playTone(430, 270, 0.055, 0.11, 'square', 0);
    this.playTone(640, 790, 0.075, 0.12, 'triangle', 0.26);
  }

  playPickup() {
    this.playTone(660, 990, 0.09, 0.12, 'sine');
  }

  playGloo() {
    this.playTone(240, 105, 0.2, 0.3, 'triangle');
    this.playTone(540, 1280, 0.12, 0.14, 'sine', 0.03);
  }

  playGlooBreak() {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1750;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.32);
  }

  playHeal() {
    this.playTone(440, 660, 0.16, 0.12, 'sine', 0);
    this.playTone(554, 880, 0.2, 0.12, 'sine', 0.12);
    this.playTone(659, 1108, 0.26, 0.12, 'sine', 0.24);
  }

  playFootstep() {
    this.playTone(95 + Math.random() * 25, 48, 0.045, 0.06, 'triangle');
  }

  playBooyah() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => {
      this.playTone(n, n * 1.01, 0.26, 0.16, 'triangle', i * 0.11);
    });
  }

  playDefeat() {
    this.playTone(330, 220, 0.25, 0.18, 'sawtooth', 0);
    this.playTone(220, 146, 0.35, 0.16, 'triangle', 0.18);
  }

  playClick() {
    this.playTone(720, 960, 0.04, 0.08, 'sine');
  }
}

export const sound = new SoundEngine();
