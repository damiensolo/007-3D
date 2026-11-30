// 1960s Q-Branch & Goldfinger (1964) Analog Foley & Studio Sound Engine
// Uses filtered noise transients, spring-reverb impulse convolution, and warm tape-filtered
// Bond harmonic voicings (Em(maj9)) instead of raw synth beeps.

export type BondSfxType =
  | 'projector-engage'
  | 'technicolor-engage'
  | 'studio-reset'
  | 'titles-sting';

let sharedCtx: AudioContext | null = null;
let reverbBuffer: AudioBuffer | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getAudioCtx(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const len = Math.floor(ctx.sampleRate * 0.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

// 1960s studio spring-reverb impulse response (warm, slightly metallic tail)
function getSpringReverbBuffer(ctx: AudioContext): AudioBuffer {
  if (reverbBuffer && reverbBuffer.sampleRate === ctx.sampleRate) return reverbBuffer;
  const len = Math.floor(ctx.sampleRate * 0.75);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      const decay = Math.exp(-t * 6.5);
      // Slight spring dispersion modulation
      const spring = 0.65 + 0.35 * Math.sin(t * 210 + ch * 1.4);
      data[i] = (Math.random() * 2 - 1) * decay * spring;
    }
  }
  reverbBuffer = buf;
  return buf;
}

// Mechanical switch / 35mm projector shutter clack
function triggerMechanicalClick(
  ctx: AudioContext,
  dest: AudioNode,
  time: number,
  centerFreq: number,
  q: number,
  duration: number,
  gainLevel: number
) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(centerFreq, time);
  bp.Q.setValueAtTime(q, time);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, time);
  g.gain.linearRampToValueAtTime(gainLevel, time + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  src.connect(bp);
  bp.connect(g);
  g.connect(dest);
  src.start(time);
  src.stop(time + duration + 0.01);
}

// Low mechanical chassis thump (relay solenoid / projector gate lock)
function triggerMechanicalThump(
  ctx: AudioContext,
  dest: AudioNode,
  time: number,
  startFreq: number,
  endFreq: number,
  duration: number,
  gainLevel: number
) {
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(startFreq, time);
  osc.frequency.exponentialRampToValueAtTime(endFreq, time + duration);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(360, time);

  const g = ctx.createGain();
  g.gain.setValueAtTime(gainLevel, time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(lp);
  lp.connect(g);
  g.connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.01);
}

// Warm 1960s John Barry vibraphone / muted-brass Bond chord (Em(maj9): E, G, B, D#, F#)
function triggerBondVibeChord(
  ctx: AudioContext,
  dryDest: AudioNode,
  wetDest: AudioNode,
  time: number,
  notes: number[],
  staggerSec: number,
  gainLevel: number
) {
  notes.forEach((freq, idx) => {
    const t0 = time + idx * staggerSec;

    // Fundamental + 4x vibraphone bar overtone
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t0);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2.0, t0);

    const warmLp = ctx.createBiquadFilter();
    warmLp.type = 'lowpass';
    warmLp.frequency.setValueAtTime(2200, t0);
    warmLp.frequency.exponentialRampToValueAtTime(850, t0 + 0.75);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(gainLevel * 0.65, t0 + 0.012);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.18, t0 + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(warmLp);
    g2.connect(warmLp);
    warmLp.connect(dryDest);
    warmLp.connect(wetDest);

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + 0.9);
    osc2.stop(t0 + 0.25);
  });
}

export function playBondSfx(type: BondSfxType, volume = 0.45, muted = false): void {
  if (muted || volume <= 0.005) return;
  const ctx = getAudioCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.min(0.45, volume * 0.55), now);
  master.connect(ctx.destination);

  const convolver = ctx.createConvolver();
  convolver.buffer = getSpringReverbBuffer(ctx);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.32, now);
  convolver.connect(wetGain);
  wetGain.connect(master);

  if (type === 'projector-engage') {
    // 1964 Subtle: 35mm optical projector shutter click + heavy brass relay + subtle Bond vibraphone arpeggio
    triggerMechanicalClick(ctx, master, now, 1850, 2.8, 0.032, 0.42);
    triggerMechanicalThump(ctx, master, now + 0.005, 145, 52, 0.075, 0.35);
    triggerMechanicalClick(ctx, master, now + 0.055, 2900, 3.5, 0.025, 0.28);
    // Warm Em(maj9) vibraphone brush (E4, G4, B4, F#5)
    triggerBondVibeChord(ctx, master, convolver, now + 0.04, [329.63, 392.0, 493.88, 739.99], 0.038, 0.16);
  } else if (type === 'technicolor-engage') {
    // 1964 Technicolor: 3-strip projector gate lock + 3-frame shutter burst + full Goldfinger vibraphone/chime swell
    triggerMechanicalClick(ctx, master, now, 1600, 2.2, 0.035, 0.45);
    triggerMechanicalThump(ctx, master, now, 165, 48, 0.09, 0.42);
    triggerMechanicalClick(ctx, master, now + 0.042, 2400, 3.0, 0.022, 0.26);
    triggerMechanicalClick(ctx, master, now + 0.084, 2400, 3.0, 0.022, 0.22);
    // Classic Bond spy-chord voicing (E4, G4, B4, D#5, F#5)
    triggerBondVibeChord(
      ctx,
      master,
      convolver,
      now + 0.05,
      [329.63, 392.0, 493.88, 622.25, 739.99],
      0.032,
      0.19
    );
  } else if (type === 'studio-reset') {
    // Studio Original: Crisp Lucas British toggle snap + damped reel-to-reel tape stop thump
    triggerMechanicalClick(ctx, master, now, 2400, 3.2, 0.024, 0.44);
    triggerMechanicalClick(ctx, master, now + 0.018, 1250, 2.0, 0.038, 0.32);
    triggerMechanicalThump(ctx, master, now + 0.01, 115, 42, 0.08, 0.36);
  } else if (type === 'titles-sting') {
    // Titles Replay: 35mm film-gate latch + classic low-to-high John Barry Em(maj9) spy chord
    triggerMechanicalClick(ctx, master, now, 2100, 2.5, 0.03, 0.38);
    triggerMechanicalThump(ctx, master, now, 130, 44, 0.1, 0.4);
    triggerBondVibeChord(
      ctx,
      master,
      convolver,
      now + 0.03,
      [164.81, 246.94, 329.63, 392.0, 622.25, 739.99],
      0.035,
      0.18
    );
  }
}
