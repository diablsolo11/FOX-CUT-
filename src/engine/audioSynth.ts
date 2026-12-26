import { AudioFxSettings, SynthAudioPresetId, TimelineClip, TrackSettings } from '../types/editor';
import { getClipFadeGain } from './mediaUtils';

interface ActiveAudioEntry {
  source: AudioBufferSourceNode;
  nodes: AudioNode[];
  cleanups: (() => void)[];
}

interface VideoFxRoute {
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  nodes: AudioNode[];
  cleanups: (() => void)[];
  fxKey: string;
  dest: AudioNode;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private isolatedCache = new Map<string, AudioBuffer>();
  private irCache = new Map<string, AudioBuffer>();
  private activeNodes: ActiveAudioEntry[] = [];
  private videoRoutes = new WeakMap<HTMLVideoElement, VideoFxRoute>();
  private activeVideos = new Set<HTMLVideoElement>();
  private previewSource: AudioBufferSourceNode | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  /**
   * Plays a rich cinematic RED FOX intro audio logo for the splash screen.
   */
  public playSplashIntroSound(): boolean {
    try {
      const ctx = this.ensureContext();
      if (ctx.state !== 'running') {
        void ctx.resume();
      }
      const now = ctx.currentTime + 0.04;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.55, now + 0.14);
      master.gain.exponentialRampToValueAtTime(0.001, now + 2.05);
      master.connect(ctx.destination);

      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(115, now);
      subOsc.frequency.exponentialRampToValueAtTime(48, now + 0.55);
      subOsc.frequency.exponentialRampToValueAtTime(36, now + 1.6);
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(0.58, now + 0.09);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
      subOsc.connect(subGain);
      subGain.connect(master);
      subOsc.start(now);
      subOsc.stop(now + 1.85);

      const noiseLen = Math.floor(ctx.sampleRate * 0.9);
      const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const noiseData = noiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        noiseData[i] = (Math.random() * 2 - 1) * Math.sin((i / noiseLen) * Math.PI);
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.Q.value = 3.2;
      noiseFilter.frequency.setValueAtTime(220, now);
      noiseFilter.frequency.exponentialRampToValueAtTime(3400, now + 0.42);
      noiseFilter.frequency.exponentialRampToValueAtTime(520, now + 0.85);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.24, now + 0.35);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start(now);

      const notes = [293.66, 440.0, 587.33, 880.0];
      notes.forEach((freq, idx) => {
        const t0 = now + 0.28 + idx * 0.055;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const g = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(4200, t0);
        lp.frequency.exponentialRampToValueAtTime(950, t0 + 1.45);

        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2, t0);

        const ovGain = ctx.createGain();
        ovGain.gain.value = 0.16;

        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.16 - idx * 0.02, t0 + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.45);

        osc.connect(lp);
        overtone.connect(ovGain);
        ovGain.connect(lp);
        lp.connect(g);
        g.connect(master);

        osc.start(t0);
        overtone.start(t0);
        osc.stop(t0 + 1.55);
        overtone.stop(t0 + 1.55);
      });

      return ctx.state === 'running';
    } catch {
      return false;
    }
  }

  private createSaturationCurve(amount = 18): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  /**
   * Generates and caches realistic stereo convolution reverb impulse responses
   * for natural acoustic spaces (Control Room, Vocal Booth, Arena, Cavern, Underwater).
   */
  private getImpulseResponse(
    ctx: AudioContext,
    type: 'studio-booth' | 'dark-room' | 'cathedral-stadium' | 'demon-cavern' | 'underwater-tank'
  ): AudioBuffer {
    const key = `${type}:${ctx.sampleRate}`;
    const cached = this.irCache.get(key);
    if (cached) return cached;

    const sr = ctx.sampleRate;
    const cfg = {
      'studio-booth': { dur: 0.22, decay: 4.5, preDelay: 0.006, damp: 0.35 },
      'dark-room': { dur: 0.46, decay: 3.4, preDelay: 0.012, damp: 0.55 },
      'cathedral-stadium': { dur: 1.85, decay: 2.3, preDelay: 0.032, damp: 0.42 },
      'demon-cavern': { dur: 1.35, decay: 2.6, preDelay: 0.022, damp: 0.68 },
      'underwater-tank': { dur: 0.78, decay: 3.0, preDelay: 0.01, damp: 0.85 },
    }[type];

    const len = Math.max(256, Math.floor(sr * cfg.dur));
    const preSamples = Math.floor(sr * cfg.preDelay);
    const ir = ctx.createBuffer(2, len, sr);

    // Deterministic pseudo-random noise for consistent, smooth acoustic tails
    let seed = 1337 + type.length * 91;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        if (i < preSamples) {
          data[i] = 0;
          continue;
        }
        const t = (i - preSamples) / Math.max(1, len - preSamples);
        const env = Math.pow(1 - t, cfg.decay) * (1 - Math.exp(-t * 45));
        const raw = rand() * env;
        // Progressive high-frequency air absorption damping
        const alpha = Math.max(0.05, 1 - cfg.damp * (0.45 + 0.55 * t));
        lp = lp + alpha * (raw - lp);
        data[i] = lp * 0.65;
      }
      // Subtle early reflections for spatial realism
      const erTimes = type === 'cathedral-stadium' ? [0.018, 0.035, 0.062, 0.095] : [0.008, 0.017, 0.029];
      erTimes.forEach((sec, idx) => {
        const pos = Math.min(len - 1, Math.floor(sec * sr) + ch * 19);
        data[pos] += (ch === 0 ? 1 : -1) * (0.28 / (idx + 1));
      });
    }

    this.irCache.set(key, ir);
    return ir;
  }

  /**
   * Fast iterative radix-2 Cooley-Tukey FFT (in-place) for STFT spectral voice isolation.
   */
  private fftInPlace(re: Float32Array, im: Float32Array, inverse: boolean): void {
    const n = re.length;
    // Bit-reversal permutation
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) {
        j ^= bit;
      }
      j ^= bit;
      if (i < j) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }

    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const angle = (sign * 2 * Math.PI) / len;
      const wLenR = Math.cos(angle);
      const wLenI = Math.sin(angle);
      for (let i = 0; i < n; i += len) {
        let wR = 1;
        let wI = 0;
        for (let j = 0; j < half; j++) {
          const uR = re[i + j];
          const uI = im[i + j];
          const vR = re[i + j + half] * wR - im[i + j + half] * wI;
          const vI = re[i + j + half] * wI + im[i + j + half] * wR;
          re[i + j] = uR + vR;
          im[i + j] = uI + vI;
          re[i + j + half] = uR - vR;
          im[i + j + half] = uI - vI;
          const nextWR = wR * wLenR - wI * wLenI;
          wI = wR * wLenI + wI * wLenR;
          wR = nextWR;
        }
      }
    }

    if (inverse) {
      const invN = 1 / n;
      for (let i = 0; i < n; i++) {
        re[i] *= invN;
        im[i] *= invN;
      }
    }
  }

  /**
   * Studio-Grade STFT Spectral Voice Isolation on decoded AudioBuffers:
   * 1. 512-pt 75%-overlap Hann STFT with per-bin Stereo Mid/Side Music Cancellation
   * 2. Per-frequency Minimum-Statistics Noise Profile estimation (captures hum, fan, wind, traffic, steady music)
   * 3. Ephraim-Malah Decision-Directed Wiener Filtering (eliminates "watery" musical noise artifacts)
   * 4. Harmonic Speech-Band VAD with hangover (-48dB background silence between words) + gentle vocal polish
   */
  private isolateSpeakerBuffer(source: AudioBuffer, strengthPct: number): AudioBuffer {
    const ctx = this.ensureContext();
    const strength = Math.max(0.2, Math.min(1, strengthPct / 100));
    const sr = source.sampleRate;
    const len = source.length;
    const channels = source.numberOfChannels;
    const out = ctx.createBuffer(channels, len, sr);

    const ch0 = source.getChannelData(0);
    const ch1 = channels > 1 ? source.getChannelData(1) : null;

    // Build Mid & Side channels (Mid holds center-panned human voice; Side holds wide music/reverb)
    const mid = new Float32Array(len);
    const side = ch1 ? new Float32Array(len) : null;
    if (ch1 && side) {
      for (let i = 0; i < len; i++) {
        mid[i] = (ch0[i] + ch1[i]) * 0.5;
        side[i] = (ch0[i] - ch1[i]) * 0.5;
      }
    } else {
      mid.set(ch0);
    }

    const N = 512;
    const halfN = N >> 1; // 256 -> bins 0..256 (257 bins)
    const numBins = halfN + 1;
    const hop = 128; // 75% overlap (COLA with Hann^2 = 1.5)
    const numFrames = Math.max(1, Math.ceil((len - N) / hop) + 2);

    // Precompute Periodic Hann window
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N));
    }

    // Speech frequency band prior weights per bin (preserves 100Hz-4.5kHz speech, kills rumble & hiss)
    const bandWeight = new Float32Array(numBins);
    const binHz = sr / N;
    const speechStartBin = Math.max(1, Math.floor(190 / binHz));
    const speechEndBin = Math.min(halfN, Math.ceil(3650 / binHz));
    const lowEndBin = Math.max(1, Math.floor(145 / binHz));

    for (let k = 0; k < numBins; k++) {
      const f = k * binHz;
      if (f < 85) {
        bandWeight[k] = 0.015;
      } else if (f < 140) {
        bandWeight[k] = 0.015 + ((f - 85) / 55) * 0.86;
      } else if (f <= 4100) {
        bandWeight[k] = 1.0;
      } else if (f <= 7400) {
        const t = (f - 4100) / 3300;
        bandWeight[k] = 1.0 - t * (0.35 + strength * 0.35);
      } else {
        bandWeight[k] = Math.max(0.04, 0.25 - strength * 0.2);
      }
    }

    // Pass 1: Sample frames to estimate per-bin background noise PSD + global speech energy profile
    const sampleStep = Math.max(1, Math.floor(numFrames / 160));
    const sampledCount = Math.ceil(numFrames / sampleStep);
    const binSamples = Array.from({ length: numBins }, () => new Float32Array(sampledCount));
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    const sRe = side ? new Float32Array(N) : null;
    const sIm = side ? new Float32Array(N) : null;

    const speechBandEnergy = new Float32Array(numFrames);
    const nonSpeechEnergy = new Float32Array(numFrames);

    let sampleIdx = 0;
    for (let f = 0; f < numFrames; f++) {
      const offset = f * hop;
      for (let i = 0; i < N; i++) {
        const idx = offset + i;
        re[i] = idx < len ? mid[idx] * win[i] : 0;
        im[i] = 0;
      }
      this.fftInPlace(re, im, false);

      let spSum = 0;
      let nsSum = 0;
      const storeSample = f % sampleStep === 0 && sampleIdx < sampledCount;

      for (let k = 0; k < numBins; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        if (storeSample) {
          binSamples[k][sampleIdx] = p;
        }
        if (k >= speechStartBin && k <= speechEndBin) {
          spSum += p;
        } else if (k <= lowEndBin || k > speechEndBin + 18) {
          nsSum += p;
        }
      }
      if (storeSample) sampleIdx++;
      speechBandEnergy[f] = spSum / Math.max(1, speechEndBin - speechStartBin + 1);
      nonSpeechEnergy[f] = nsSum / Math.max(1, numBins - (speechEndBin - speechStartBin + 1));
    }

    // Per-frequency noise floor (22nd percentile per bin -> locks onto stationary noise/hum/music bed)
    const noisePSD = new Float32Array(numBins);
    const pctIdx = Math.max(0, Math.min(sampleIdx - 1, Math.floor(sampleIdx * 0.22)));
    for (let k = 0; k < numBins; k++) {
      const slice = binSamples[k].subarray(0, sampleIdx);
      slice.sort();
      // Slightly scale noise floor with user isolation strength
      noisePSD[k] = Math.max(1e-10, slice[pctIdx] * (1.15 + strength * 1.45));
    }

    // Compute smooth Voice Activity Detection (VAD) across frames with hangover
    const sortedSpeech = Array.from(speechBandEnergy).filter((v) => v > 1e-9).sort((a, b) => a - b);
    const spFloor = sortedSpeech.length > 4 ? sortedSpeech[Math.floor(sortedSpeech.length * 0.22)] : 1e-6;
    const spPeak = sortedSpeech.length > 4 ? sortedSpeech[Math.floor(sortedSpeech.length * 0.92)] : 1e-3;
    const vadOpenThresh = Math.max(spFloor * (2.6 + strength * 2.4), spPeak * (0.012 + strength * 0.025));
    const vadCloseThresh = vadOpenThresh * 0.42;

    const vad = new Float32Array(numFrames);
    let hangover = 0;
    const hangoverFrames = Math.round((sr * 0.11) / hop); // ~110ms natural tail hold
    let smoothVad = 0;

    for (let f = 0; f < numFrames; f++) {
      const sp = speechBandEnergy[f];
      const ns = nonSpeechEnergy[f];
      // Speech purity penalizes frames that are pure rumble/static/percussion
      const purity = sp / (sp + ns * 0.85 + 1e-9);
      const score = sp * (0.35 + 0.65 * purity);

      let targetVad = 0;
      if (score >= vadOpenThresh) {
        targetVad = 1;
        hangover = hangoverFrames;
      } else if (hangover > 0) {
        targetVad = 0.88;
        hangover--;
      } else if (score > vadCloseThresh) {
        const r = (score - vadCloseThresh) / Math.max(1e-9, vadOpenThresh - vadCloseThresh);
        targetVad = r * r * (3 - 2 * r);
      }
      // Fast attack, smooth release across frames
      smoothVad = targetVad > smoothVad ? smoothVad * 0.3 + targetVad * 0.7 : smoothVad * 0.78 + targetVad * 0.22;
      vad[f] = smoothVad;
    }

    // Pass 2: Ephraim-Malah Decision-Directed Spectral Wiener + Stereo Side Cancellation + Overlap-Add
    const result = new Float32Array(len);
    const normAcc = new Float32Array(len);
    const prevCleanSNR = new Float32Array(numBins);
    const prevGain = new Float32Array(numBins);
    prevGain.fill(1);

    const alphaOverSub = 1.25 + strength * 2.35;
    const wienerBeta = 0.55 + strength * 0.95;
    const minGain = Math.max(0.004, 1 - strength * 0.994); // Up to -48dB floor!

    for (let f = 0; f < numFrames; f++) {
      const offset = f * hop;
      for (let i = 0; i < N; i++) {
        const idx = offset + i;
        re[i] = idx < len ? mid[idx] * win[i] : 0;
        im[i] = 0;
      }
      this.fftInPlace(re, im, false);

      if (side && sRe && sIm) {
        for (let i = 0; i < N; i++) {
          const idx = offset + i;
          sRe[i] = idx < len ? side[idx] * win[i] : 0;
          sIm[i] = 0;
        }
        this.fftInPlace(sRe, sIm, false);
      }

      const frameVadGain = minGain + (1 - minGain) * vad[f];

      for (let k = 0; k < numBins; k++) {
        const pMid = re[k] * re[k] + im[k] * im[k];

        // Per-bin stereo side rejection (strips wide-panned music, reverb & crowd ambience!)
        let stereoMask = 1;
        if (sRe && sIm) {
          const pSide = sRe[k] * sRe[k] + sIm[k] * sIm[k];
          const sideFrac = pSide / (pMid + pSide + 1e-10);
          if (sideFrac > 0.18) {
            stereoMask = Math.max(0.05, 1 - strength * 1.45 * (sideFrac - 0.14));
          }
        }

        // Decision-directed a-priori SNR estimation (eliminates metallic musical noise)
        const postSNR = pMid / noisePSD[k];
        const instSNR = Math.max(0, postSNR - alphaOverSub);
        const prioriSNR = 0.82 * prevCleanSNR[k] + 0.18 * instSNR;

        // Spectral Wiener filter gain
        const wiener = prioriSNR / (prioriSNR + wienerBeta);
        // Smooth gain across consecutive frames for silky vocal texture
        const smoothedSpectral = prevGain[k] * 0.25 + wiener * 0.75;
        prevGain[k] = smoothedSpectral;
        prevCleanSNR[k] = Math.min(40, smoothedSpectral * smoothedSpectral * postSNR);

        const g = Math.max(minGain, Math.min(1, smoothedSpectral * stereoMask * bandWeight[k] * frameVadGain));
        re[k] *= g;
        im[k] *= g;
        if (k > 0 && k < halfN) {
          re[N - k] *= g;
          im[N - k] *= g;
        }
      }

      this.fftInPlace(re, im, true);

      for (let i = 0; i < N; i++) {
        const idx = offset + i;
        if (idx < len) {
          const w = win[i];
          result[idx] += re[i] * w;
          normAcc[idx] += w * w;
        }
      }
    }

    // Normalize COLA window sum + gentle vocal makeup & soft limiting
    const out0 = out.getChannelData(0);
    const out1 = channels > 1 ? out.getChannelData(1) : null;
    const makeup = 1.08 + strength * 0.22;

    for (let i = 0; i < len; i++) {
      const nVal = normAcc[i] > 1e-4 ? result[i] / normAcc[i] : result[i];
      // Soft tanh limiter prevents harsh digital clipping while keeping speaker voice full
      const boosted = nVal * makeup;
      const clean = Math.abs(boosted) > 0.85 ? Math.tanh(boosted) * 0.96 : boosted;
      out0[i] = clean;
      if (out1) out1[i] = clean;
    }

    return out;
  }

  public hasActiveAudioFx(fx?: AudioFxSettings): boolean {
    if (!fx) return false;
    return Boolean(
      fx.denoise ||
        fx.voiceEnhance ||
        fx.bassBoost ||
        (fx.voiceEffect && fx.voiceEffect !== 'none')
    );
  }

  /**
   * Builds a studio-grade real-time Web Audio DSP filter graph:
   * - Pro Speaker-Only Voice Isolation (Stereo Center Matrix + 24dB/oct HPF + Triple Hum Notch +
   *   Real-Time Spectral Speech-vs-Noise Gate + Dynamic De-Hisser LPF + Broadcast Compressor)
   * - Voice Clarity & Deep Bass Boost
   * - 15 Studio-Realistic Voice Effects backed by ConvolverNode acoustic spaces (including Front Man)
   */
  public connectAudioFxChain(
    ctx: AudioContext,
    input: AudioNode,
    output: AudioNode,
    fx?: AudioFxSettings,
    options?: { skipLiveGate?: boolean }
  ): { nodes: AudioNode[]; cleanups: (() => void)[] } {
    if (!this.hasActiveAudioFx(fx)) {
      input.connect(output);
      return { nodes: [], cleanups: [] };
    }

    const created: AudioNode[] = [];
    const cleanups: (() => void)[] = [];
    let current: AudioNode = input;

    const chainNode = (node: AudioNode) => {
      current.connect(node);
      created.push(node);
      current = node;
    };

    const strength = Math.max(0.2, Math.min(1, (fx?.denoiseStrength ?? 82) / 100));

    // 1. Pro Speaker-Only Voice Isolation
    if (fx?.denoise) {
      // Mono center-vocal extraction cancels wide-stereo background music & room reverb
      const monoSum = ctx.createGain();
      monoSum.channelCount = 1;
      monoSum.channelCountMode = 'explicit';
      monoSum.channelInterpretation = 'speakers';
      chainNode(monoSum);

      // 4th-order (24dB/oct) High-Pass removes traffic, wind, footsteps, AC rumble & sub-bass
      const hpFreq = 115 + strength * 85; // 132Hz..200Hz
      const hpf1 = ctx.createBiquadFilter();
      hpf1.type = 'highpass';
      hpf1.frequency.value = hpFreq;
      hpf1.Q.value = 0.72;
      chainNode(hpf1);

      const hpf2 = ctx.createBiquadFilter();
      hpf2.type = 'highpass';
      hpf2.frequency.value = hpFreq;
      hpf2.Q.value = 0.72;
      chainNode(hpf2);

      // Triple AC mains hum notch (50Hz, 60Hz, 100Hz)
      [50, 60, 100].forEach((freq) => {
        const notch = ctx.createBiquadFilter();
        notch.type = 'notch';
        notch.frequency.value = freq;
        notch.Q.value = 8;
        chainNode(notch);
      });

      // Dynamic De-Hisser Low-Pass (opens naturally for speech consonants, clamps hiss during pauses!)
      const dynLpf = ctx.createBiquadFilter();
      dynLpf.type = 'lowpass';
      dynLpf.frequency.value = 6600 - strength * 1900;
      dynLpf.Q.value = 0.72;
      chainNode(dynLpf);

      // Subtle mud carve + studio vocal presence polish
      const mudCut = ctx.createBiquadFilter();
      mudCut.type = 'peaking';
      mudCut.frequency.value = 340;
      mudCut.Q.value = 1.2;
      mudCut.gain.value = -2.2 * strength;
      chainNode(mudCut);

      const vocalPresence = ctx.createBiquadFilter();
      vocalPresence.type = 'peaking';
      vocalPresence.frequency.value = 2700;
      vocalPresence.Q.value = 1.1;
      vocalPresence.gain.value = 2.4 + strength * 2.2;
      chainNode(vocalPresence);

      // Real-Time Spectral Speech-to-Noise Ratio Gate + Dynamic De-Hisser for live <video> streams
      if (!options?.skipLiveGate) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.42;
        const gateGain = ctx.createGain();
        gateGain.gain.value = 1;

        current.connect(analyser);
        current.connect(gateGain);
        created.push(analyser, gateGain);
        current = gateGain;

        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const binHz = ctx.sampleRate / analyser.fftSize;
        const spStart = Math.max(1, Math.floor(210 / binHz));
        const spEnd = Math.min(freqData.length - 1, Math.ceil(3500 / binHz));
        const hiStart = Math.min(freqData.length - 1, Math.ceil(4600 / binHz));
        const hiEnd = Math.min(freqData.length - 1, Math.ceil(9500 / binHz));

        let adaptiveFloor = 16;
        let holdTicks = 0;
        const floorGain = Math.max(0.008, 1 - strength * 0.99);
        const openLpfHz = 6800 - strength * 1500;
        const closedLpfHz = Math.max(1150, 2600 - strength * 1350);

        const gateInterval = window.setInterval(() => {
          try {
            analyser.getByteFrequencyData(freqData);
            let spSum = 0;
            let spCount = 0;
            for (let b = spStart; b <= spEnd; b++) {
              spSum += freqData[b];
              spCount++;
            }
            let hiSum = 0;
            let hiCount = 0;
            for (let b = hiStart; b <= hiEnd; b++) {
              hiSum += freqData[b];
              hiCount++;
            }

            const speechAvg = spCount > 0 ? spSum / spCount : 0;
            const hissAvg = hiCount > 0 ? hiSum / hiCount : 0;
            // Weight strongly toward clean speech-band dominance over broadband hiss
            const speechScore = Math.max(0, speechAvg - hissAvg * 0.35 * strength);

            if (speechScore < adaptiveFloor) {
              adaptiveFloor = adaptiveFloor * 0.82 + speechScore * 0.18;
            } else {
              adaptiveFloor = adaptiveFloor * 0.993 + speechScore * 0.007;
            }

            const thresh = Math.max(15 + strength * 24, adaptiveFloor * (1.65 + strength * 1.15));
            const now = ctx.currentTime;
            if (speechScore >= thresh) {
              holdTicks = 8; // ~128ms hold preserves word endings cleanly
              gateGain.gain.setTargetAtTime(1.1, now, 0.006);
              dynLpf.frequency.setTargetAtTime(openLpfHz, now, 0.015);
            } else if (holdTicks > 0) {
              holdTicks--;
              gateGain.gain.setTargetAtTime(0.86, now, 0.025);
              dynLpf.frequency.setTargetAtTime(openLpfHz * 0.82, now, 0.03);
            } else {
              gateGain.gain.setTargetAtTime(floorGain, now, 0.048);
              dynLpf.frequency.setTargetAtTime(closedLpfHz, now, 0.045);
            }
          } catch {
            // ignore disposed analyser
          }
        }, 16);

        cleanups.push(() => window.clearInterval(gateInterval));
      }

      // Broadcast leveling compressor
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -22;
      comp.knee.value = 14;
      comp.ratio.value = 4.0;
      comp.attack.value = 0.005;
      comp.release.value = 0.13;
      chainNode(comp);
    }

    // 2. Voice Clarity Enhancement
    if (fx?.voiceEnhance) {
      const lowCut = ctx.createBiquadFilter();
      lowCut.type = 'highpass';
      lowCut.frequency.value = 90;
      chainNode(lowCut);

      const mudCarve = ctx.createBiquadFilter();
      mudCarve.type = 'peaking';
      mudCarve.frequency.value = 320;
      mudCarve.Q.value = 1.2;
      mudCarve.gain.value = -2.4;
      chainNode(mudCarve);

      const clarity = ctx.createBiquadFilter();
      clarity.type = 'peaking';
      clarity.frequency.value = 3200;
      clarity.Q.value = 1.05;
      clarity.gain.value = 4.2;
      chainNode(clarity);

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 8800;
      air.gain.value = 2.6;
      chainNode(air);
    }

    // 3. Deep Bass Boost
    if (fx?.bassBoost) {
      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 115;
      bass.gain.value = 6.8;
      chainNode(bass);
    }

    // 4. Studio-Realistic Voice Effects (15 Presets with ConvolverNode Acoustic Spaces)
    const preset = fx?.voiceEffect || 'none';

    if (preset === 'frontman') {
      // 🎭 FRONT MAN (SQUID GAME) — Realistic cold deep masked modulator + polygonal mask resonance + dark control room
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 82;
      chainNode(hp);

      // Authoritative chest bass warmth
      const chest = ctx.createBiquadFilter();
      chest.type = 'peaking';
      chest.frequency.value = 132;
      chest.Q.value = 1.0;
      chest.gain.value = 7.2;
      chainNode(chest);

      // Hard geometric black mask acoustic cavity resonance + nasal scoop
      const maskCavity = ctx.createBiquadFilter();
      maskCavity.type = 'peaking';
      maskCavity.frequency.value = 640;
      maskCavity.Q.value = 2.1;
      maskCavity.gain.value = 5.4;
      chainNode(maskCavity);

      const maskScoop = ctx.createBiquadFilter();
      maskScoop.type = 'peaking';
      maskScoop.frequency.value = 1280;
      maskScoop.Q.value = 1.8;
      maskScoop.gain.value = -3.8;
      chainNode(maskScoop);

      // Crisp masked consonant clarity + enclosed intercom top rolloff
      const micEdge = ctx.createBiquadFilter();
      micEdge.type = 'peaking';
      micEdge.frequency.value = 2650;
      micEdge.Q.value = 1.4;
      micEdge.gain.value = 4.2;
      chainNode(micEdge);

      const maskLp = ctx.createBiquadFilter();
      maskLp.type = 'lowpass';
      maskLp.frequency.value = 4500;
      maskLp.Q.value = 0.85;
      chainNode(maskLp);

      // Parallel Dry/Wet Covert Voice-Changer Modulator (keeps words 100% intelligible & realistic!)
      const modBus = ctx.createGain();
      const dryCore = ctx.createGain();
      dryCore.gain.value = 0.56;
      const wetMod = ctx.createGain();
      wetMod.gain.value = 0.52;

      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.65;
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = 46;
      const carrierDepth = ctx.createGain();
      carrierDepth.gain.value = 0.42;
      carrier.connect(carrierDepth);
      carrierDepth.connect(ringGain.gain);
      carrier.start();
      cleanups.push(() => {
        try {
          carrier.stop();
          carrier.disconnect();
        } catch {
          // ignore
        }
      });

      const grit = ctx.createWaveShaper();
      grit.curve = this.createSaturationCurve(11);
      grit.oversample = '2x';

      current.connect(dryCore);
      dryCore.connect(modBus);
      current.connect(ringGain);
      ringGain.connect(grit);
      grit.connect(wetMod);
      wetMod.connect(modBus);

      created.push(modBus, dryCore, wetMod, ringGain, carrier, carrierDepth, grit);
      current = modBus;

      // Commanding broadcast compressor
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 10;
      comp.ratio.value = 5.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.11;
      chainNode(comp);

      // Micro hard-mask reflection (8.5ms) + Real Dark Control-Room Convolution Reverb
      const maskRefl = ctx.createDelay(0.05);
      maskRefl.delayTime.value = 0.0085;
      const maskReflWet = ctx.createGain();
      maskReflWet.gain.value = 0.24;

      const roomConv = ctx.createConvolver();
      roomConv.buffer = this.getImpulseResponse(ctx, 'dark-room');
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.24;

      current.connect(output);
      current.connect(maskRefl);
      maskRefl.connect(maskReflWet);
      maskReflWet.connect(output);
      current.connect(roomConv);
      roomConv.connect(roomWet);
      roomWet.connect(output);
      created.push(maskRefl, maskReflWet, roomConv, roomWet);
    } else if (preset === 'studio') {
      // Studio Podcast (Shure SM7B / Broadcast Vocal Chain + subtle vocal booth convolution)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 80;
      chainNode(hp);

      const warm = ctx.createBiquadFilter();
      warm.type = 'lowshelf';
      warm.frequency.value = 140;
      warm.gain.value = 3.6;
      chainNode(warm);

      const boxCut = ctx.createBiquadFilter();
      boxCut.type = 'peaking';
      boxCut.frequency.value = 360;
      boxCut.Q.value = 1.4;
      boxCut.gain.value = -2.6;
      chainNode(boxCut);

      const crisp = ctx.createBiquadFilter();
      crisp.type = 'peaking';
      crisp.frequency.value = 3400;
      crisp.Q.value = 1.0;
      crisp.gain.value = 3.4;
      chainNode(crisp);

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 9500;
      air.gain.value = 2.4;
      chainNode(air);

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -19;
      comp.knee.value = 12;
      comp.ratio.value = 3.6;
      comp.attack.value = 0.008;
      comp.release.value = 0.14;
      chainNode(comp);

      const booth = ctx.createConvolver();
      booth.buffer = this.getImpulseResponse(ctx, 'studio-booth');
      const boothWet = ctx.createGain();
      boothWet.gain.value = 0.11;

      current.connect(output);
      current.connect(booth);
      booth.connect(boothWet);
      boothWet.connect(output);
      created.push(booth, boothWet);
    } else if (preset === 'deep') {
      // Deep Movie-Trailer Narrator
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 65;
      chainNode(hp);

      const sub = ctx.createBiquadFilter();
      sub.type = 'lowshelf';
      sub.frequency.value = 130;
      sub.gain.value = 6.8;
      chainNode(sub);

      const clearMud = ctx.createBiquadFilter();
      clearMud.type = 'peaking';
      clearMud.frequency.value = 350;
      clearMud.Q.value = 1.3;
      clearMud.gain.value = -3.0;
      chainNode(clearMud);

      const narratorEdge = ctx.createBiquadFilter();
      narratorEdge.type = 'peaking';
      narratorEdge.frequency.value = 2800;
      narratorEdge.gain.value = 3.0;
      chainNode(narratorEdge);

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 4.2;
      chainNode(comp);

      const room = ctx.createConvolver();
      room.buffer = this.getImpulseResponse(ctx, 'dark-room');
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.15;

      current.connect(output);
      current.connect(room);
      room.connect(roomWet);
      roomWet.connect(output);
      created.push(room, roomWet);
    } else if (preset === 'demon') {
      // Realistic Dark Demon (parallel sub growl + cavern convolution reverb)
      const sub = ctx.createBiquadFilter();
      sub.type = 'lowshelf';
      sub.frequency.value = 160;
      sub.gain.value = 9.0;
      chainNode(sub);

      const bus = ctx.createGain();
      const dry = ctx.createGain();
      dry.gain.value = 0.52;
      const wet = ctx.createGain();
      wet.gain.value = 0.58;

      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.6;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 34;
      const depth = ctx.createGain();
      depth.gain.value = 0.42;
      osc.connect(depth);
      depth.connect(ringGain.gain);
      osc.start();
      cleanups.push(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });

      const dist = ctx.createWaveShaper();
      dist.curve = this.createSaturationCurve(22);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;

      current.connect(dry);
      dry.connect(bus);
      current.connect(ringGain);
      ringGain.connect(dist);
      dist.connect(lp);
      lp.connect(wet);
      wet.connect(bus);
      created.push(bus, dry, wet, ringGain, osc, depth, dist, lp);
      current = bus;

      const cavern = ctx.createConvolver();
      cavern.buffer = this.getImpulseResponse(ctx, 'demon-cavern');
      const cavWet = ctx.createGain();
      cavWet.gain.value = 0.36;

      current.connect(output);
      current.connect(cavern);
      cavern.connect(cavWet);
      cavWet.connect(output);
      created.push(cavern, cavWet);
    } else if (preset === 'anonymous') {
      // Anonymous Hacker Mask (intelligible covert voice scrambler + dark room)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 175;
      chainNode(hp);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;
      chainNode(lp);

      const bus = ctx.createGain();
      const dry = ctx.createGain();
      dry.gain.value = 0.55;
      const wet = ctx.createGain();
      wet.gain.value = 0.48;

      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.64;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 66;
      const depth = ctx.createGain();
      depth.gain.value = 0.36;
      osc.connect(depth);
      depth.connect(ringGain.gain);
      osc.start();
      cleanups.push(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });

      current.connect(dry);
      dry.connect(bus);
      current.connect(ringGain);
      ringGain.connect(wet);
      wet.connect(bus);
      created.push(bus, dry, wet, ringGain, osc, depth);
      current = bus;

      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = 0.013;
      const fb = ctx.createGain();
      fb.gain.value = 0.42;
      const combWet = ctx.createGain();
      combWet.gain.value = 0.32;

      const room = ctx.createConvolver();
      room.buffer = this.getImpulseResponse(ctx, 'dark-room');
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.18;

      current.connect(output);
      current.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(combWet);
      combWet.connect(output);
      current.connect(room);
      room.connect(roomWet);
      roomWet.connect(output);
      created.push(delay, fb, combWet, room, roomWet);
    } else if (preset === 'robot') {
      // Clean Sci-Fi Android / Robot (dual metallic comb + subtle 92Hz vocoder)
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 1450;
      presence.Q.value = 1.5;
      presence.gain.value = 5.0;
      chainNode(presence);

      const bus = ctx.createGain();
      const dry = ctx.createGain();
      dry.gain.value = 0.45;
      const wet = ctx.createGain();
      wet.gain.value = 0.58;

      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.62;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 92;
      const depth = ctx.createGain();
      depth.gain.value = 0.44;
      osc.connect(depth);
      depth.connect(ringGain.gain);
      osc.start();
      cleanups.push(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });

      current.connect(dry);
      dry.connect(bus);
      current.connect(ringGain);
      ringGain.connect(wet);
      wet.connect(bus);
      created.push(bus, dry, wet, ringGain, osc, depth);
      current = bus;

      const c1 = ctx.createDelay(0.1);
      c1.delayTime.value = 0.016;
      const fb1 = ctx.createGain();
      fb1.gain.value = 0.56;
      const w1 = ctx.createGain();
      w1.gain.value = 0.48;

      const c2 = ctx.createDelay(0.1);
      c2.delayTime.value = 0.023;
      const fb2 = ctx.createGain();
      fb2.gain.value = 0.48;
      const w2 = ctx.createGain();
      w2.gain.value = 0.32;

      current.connect(output);
      current.connect(c1);
      c1.connect(fb1);
      fb1.connect(c1);
      c1.connect(w1);
      w1.connect(output);

      current.connect(c2);
      c2.connect(fb2);
      fb2.connect(c2);
      c2.connect(w2);
      w2.connect(output);
      created.push(c1, fb1, w1, c2, fb2, w2);
    } else if (preset === 'radio') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 480;
      chainNode(hp);

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1650;
      mid.Q.value = 1.6;
      mid.gain.value = 6.0;
      chainNode(mid);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2850;
      chainNode(lp);

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.createSaturationCurve(18);
      shaper.oversample = '2x';
      chainNode(shaper);

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.ratio.value = 6;
      chainNode(comp);
      current.connect(output);
    } else if (preset === 'megaphone') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 540;
      chainNode(hp);

      const horn = ctx.createBiquadFilter();
      horn.type = 'peaking';
      horn.frequency.value = 1920;
      horn.Q.value = 2.2;
      horn.gain.value = 8.5;
      chainNode(horn);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;
      chainNode(lp);

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.createSaturationCurve(28);
      shaper.oversample = '2x';
      chainNode(shaper);

      // Realistic hall/outdoor bounce for megaphone
      const room = ctx.createConvolver();
      room.buffer = this.getImpulseResponse(ctx, 'dark-room');
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.26;

      current.connect(output);
      current.connect(room);
      room.connect(roomWet);
      roomWet.connect(output);
      created.push(room, roomWet);
    } else if (preset === 'telephone') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 400;
      chainNode(hp);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2900;
      chainNode(lp);

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1450;
      mid.gain.value = 4.2;
      chainNode(mid);

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -22;
      comp.ratio.value = 5;
      chainNode(comp);
      current.connect(output);
    } else if (preset === 'high') {
      const bright = ctx.createBiquadFilter();
      bright.type = 'highshelf';
      bright.frequency.value = 2400;
      bright.gain.value = 4.8;
      chainNode(bright);
      current.connect(output);
    } else if (preset === 'whisper') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 520;
      chainNode(hp);

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 4200;
      air.gain.value = 7.2;
      chainNode(air);

      const reverb = ctx.createConvolver();
      reverb.buffer = this.getImpulseResponse(ctx, 'cathedral-stadium');
      const revWet = ctx.createGain();
      revWet.gain.value = 0.34;

      current.connect(output);
      current.connect(reverb);
      reverb.connect(revWet);
      revWet.connect(output);
      created.push(reverb, revWet);
    } else if (preset === 'underwater') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 460;
      lp.Q.value = 2.0;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.55;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 135;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);
      lfo.start();
      cleanups.push(() => {
        try {
          lfo.stop();
          lfo.disconnect();
        } catch {
          // ignore
        }
      });
      created.push(lfo, lfoGain);
      chainNode(lp);

      const tank = ctx.createConvolver();
      tank.buffer = this.getImpulseResponse(ctx, 'underwater-tank');
      const tankWet = ctx.createGain();
      tankWet.gain.value = 0.45;

      current.connect(output);
      current.connect(tank);
      tank.connect(tankWet);
      tankWet.connect(output);
      created.push(tank, tankWet);
    } else if (preset === 'vinyl') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 190;
      chainNode(hp);

      const warmMid = ctx.createBiquadFilter();
      warmMid.type = 'peaking';
      warmMid.frequency.value = 650;
      warmMid.gain.value = 3.2;
      chainNode(warmMid);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;
      chainNode(lp);

      const warm = ctx.createWaveShaper();
      warm.curve = this.createSaturationCurve(10);
      warm.oversample = '2x';
      chainNode(warm);
      current.connect(output);
    } else if (preset === 'stadium') {
      const paEq = ctx.createBiquadFilter();
      paEq.type = 'peaking';
      paEq.frequency.value = 2200;
      paEq.gain.value = 3.5;
      chainNode(paEq);

      const arena = ctx.createConvolver();
      arena.buffer = this.getImpulseResponse(ctx, 'cathedral-stadium');
      const arenaWet = ctx.createGain();
      arenaWet.gain.value = 0.52;

      const slap = ctx.createDelay(0.6);
      slap.delayTime.value = 0.165;
      const slapLp = ctx.createBiquadFilter();
      slapLp.type = 'lowpass';
      slapLp.frequency.value = 2200;
      const slapWet = ctx.createGain();
      slapWet.gain.value = 0.28;

      current.connect(output);
      current.connect(arena);
      arena.connect(arenaWet);
      arenaWet.connect(output);
      current.connect(slap);
      slap.connect(slapLp);
      slapLp.connect(slapWet);
      slapWet.connect(output);
      created.push(arena, arenaWet, slap, slapLp, slapWet);
    } else if (preset === 'echo') {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.27;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.4;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2600;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.42;

      const room = ctx.createConvolver();
      room.buffer = this.getImpulseResponse(ctx, 'dark-room');
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.22;

      current.connect(output);
      current.connect(delay);
      delay.connect(tone);
      tone.connect(feedback);
      feedback.connect(delay);
      tone.connect(wetGain);
      wetGain.connect(output);
      current.connect(room);
      room.connect(roomWet);
      roomWet.connect(output);
      created.push(delay, feedback, tone, wetGain, room, roomWet);
    } else {
      current.connect(output);
    }

    return { nodes: created, cleanups };
  }

  /**
   * Routes an HTMLVideoElement through Web Audio DSP (Speaker Voice Isolation + Front Man & Voice FX)
   * for both live playback AND MediaStream export!
   */
  public syncVideoAudioFx(
    video: HTMLVideoElement,
    clip: TimelineClip,
    effectiveMuted: boolean,
    destinationNode?: AudioNode,
    timelineTime?: number
  ): boolean {
    const hasFade = (clip.fadeIn || 0) > 0.01 || (clip.fadeOut || 0) > 0.01;
    const needsWebAudio =
      Boolean(destinationNode) ||
      this.hasActiveAudioFx(clip.audioFx) ||
      (hasFade && timelineTime !== undefined);
    const existing = this.videoRoutes.get(video);

    if (!needsWebAudio && !existing) {
      return false; // Let native HTMLVideoElement play directly with zero overhead
    }

    const targetGain =
      timelineTime !== undefined
        ? getClipFadeGain(clip, timelineTime, effectiveMuted)
        : effectiveMuted
        ? 0
        : Math.max(0, Math.min(2, clip.volume));

    try {
      const ctx = this.ensureContext();
      const dest = destinationNode || this.masterGain || ctx.destination;
      const fx = clip.audioFx;
      const fxKey = JSON.stringify({
        d: Boolean(fx?.denoise),
        ds: fx?.denoiseStrength ?? 82,
        ve: Boolean(fx?.voiceEnhance),
        bb: Boolean(fx?.bassBoost),
        vx: fx?.voiceEffect || 'none',
        isExport: Boolean(destinationNode),
      });

      if (!existing) {
        const source = ctx.createMediaElementSource(video);
        const gain = ctx.createGain();
        gain.gain.value = targetGain;
        const { nodes, cleanups } = this.connectAudioFxChain(ctx, source, gain, fx);
        gain.connect(dest);
        this.videoRoutes.set(video, { source, gain, nodes, cleanups, fxKey, dest });
        this.activeVideos.add(video);
      } else {
        existing.gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.02);
        if (existing.fxKey !== fxKey || existing.dest !== dest) {
          existing.cleanups.forEach((fn) => fn());
          try {
            existing.source.disconnect();
            existing.gain.disconnect();
          } catch {
            // ignore
          }
          existing.nodes.forEach((n) => {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          });
          const { nodes, cleanups } = this.connectAudioFxChain(ctx, existing.source, existing.gain, fx);
          existing.gain.connect(dest);
          existing.nodes = nodes;
          existing.cleanups = cleanups;
          existing.fxKey = fxKey;
          existing.dest = dest;
        }
      }

      // IMPORTANT: MediaElementAudioSourceNode requires video.muted = false to emit samples!
      video.muted = false;
      video.volume = 1;
      return true;
    } catch {
      return false;
    }
  }

  public resetVideoAudioRoutes(): void {
    this.activeVideos.forEach((video) => {
      const route = this.videoRoutes.get(video);
      if (!route || !this.ctx || !this.masterGain) return;
      if (route.dest !== this.masterGain) {
        try {
          route.gain.disconnect();
          route.gain.connect(this.masterGain);
          route.dest = this.masterGain;
        } catch {
          // ignore
        }
      }
    });
  }

  public async getBufferForClip(clip: { src?: string; synthPresetId?: SynthAudioPresetId }): Promise<AudioBuffer | null> {
    if (clip.synthPresetId) {
      const cacheKey = `synth:${clip.synthPresetId}`;
      const existing = this.bufferCache.get(cacheKey);
      if (existing) return existing;
      const generated = await this.renderSynthPreset(clip.synthPresetId);
      this.bufferCache.set(cacheKey, generated);
      return generated;
    }

    if (clip.src && !clip.src.startsWith('synth:')) {
      const existing = this.bufferCache.get(clip.src);
      if (existing) return existing;
      try {
        const res = await fetch(clip.src);
        const arrayBuf = await res.arrayBuffer();
        const ctx = this.ensureContext();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        this.bufferCache.set(clip.src, decoded);
        return decoded;
      } catch {
        return null;
      }
    }

    return null;
  }

  private async renderSynthPreset(preset: SynthAudioPresetId): Promise<AudioBuffer> {
    const sampleRate = 44100;
    const duration =
      preset === 'sfx-whoosh'
        ? 1.2
        : preset === 'sfx-pop'
        ? 0.6
        : 18;

    const offline = new OfflineAudioContext(2, Math.ceil(sampleRate * duration), sampleRate);

    if (preset === 'sfx-whoosh') {
      const noiseBuf = offline.createBuffer(1, sampleRate * 1.2, sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      const src = offline.createBufferSource();
      src.buffer = noiseBuf;
      const filter = offline.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.4;
      filter.frequency.setValueAtTime(180, 0);
      filter.frequency.exponentialRampToValueAtTime(2400, 0.48);
      filter.frequency.exponentialRampToValueAtTime(240, 1.15);

      const gain = offline.createGain();
      gain.gain.setValueAtTime(0.001, 0);
      gain.gain.linearRampToValueAtTime(0.55, 0.45);
      gain.gain.exponentialRampToValueAtTime(0.001, 1.15);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(offline.destination);
      src.start(0);
      return offline.startRendering();
    }

    if (preset === 'sfx-pop') {
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, 0);
      osc.frequency.exponentialRampToValueAtTime(880, 0.08);
      osc.frequency.exponentialRampToValueAtTime(420, 0.24);
      gain.gain.setValueAtTime(0.001, 0);
      gain.gain.linearRampToValueAtTime(0.45, 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, 0.28);
      osc.connect(gain);
      gain.connect(offline.destination);
      osc.start(0);
      osc.stop(0.32);
      return offline.startRendering();
    }

    const bpm =
      preset === 'maghreb-lofi'
        ? 92
        : preset === 'mediterranean-groove'
        ? 108
        : preset === 'vlog-upbeat'
        ? 120
        : 84;
    const beatDur = 60 / bpm;

    const chordsByPreset: Record<string, number[][]> = {
      'maghreb-lofi': [
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 329.63],
        [196.0, 246.94, 293.66, 392.0],
        [164.81, 196.0, 246.94, 329.63],
      ],
      'mediterranean-groove': [
        [293.66, 349.23, 440.0],
        [261.63, 329.63, 392.0],
        [233.08, 293.66, 349.23],
        [220.0, 277.18, 329.63],
      ],
      'vlog-upbeat': [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ],
      'cinema-pulse': [
        [146.83, 220.0, 293.66, 349.23],
        [130.81, 196.0, 261.63, 329.63],
        [116.54, 174.61, 233.08, 293.66],
        [110.0, 164.81, 220.0, 277.18],
      ],
    };

    const chords = chordsByPreset[preset] || chordsByPreset['maghreb-lofi'];
    const totalBeats = Math.floor(duration / beatDur);

    const masterFilter = offline.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = preset === 'maghreb-lofi' ? 2200 : preset === 'cinema-pulse' ? 1800 : 4800;
    masterFilter.connect(offline.destination);

    for (let bar = 0; bar * 4 < totalBeats; bar++) {
      const startTime = bar * 4 * beatDur;
      const chord = chords[bar % chords.length];
      chord.forEach((freq, idx) => {
        const osc = offline.createOscillator();
        const gain = offline.createGain();
        osc.type = preset === 'cinema-pulse' ? 'sawtooth' : idx === 0 ? 'triangle' : 'sine';
        osc.frequency.value = freq;
        const amp = preset === 'cinema-pulse' ? 0.045 : 0.065;
        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.linearRampToValueAtTime(amp, startTime + 0.08);
        gain.gain.exponentialRampToValueAtTime(amp * 0.45, startTime + 3.6 * beatDur);
        gain.gain.linearRampToValueAtTime(0.0001, Math.min(duration, startTime + 4 * beatDur));
        osc.connect(gain);
        gain.connect(masterFilter);
        osc.start(startTime);
        osc.stop(Math.min(duration, startTime + 4 * beatDur + 0.05));
      });
    }

    const noiseLen = Math.floor(sampleRate * 0.06);
    const hatBuf = offline.createBuffer(1, noiseLen, sampleRate);
    const hatData = hatBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      hatData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.015));
    }

    for (let b = 0; b < totalBeats; b++) {
      const t = b * beatDur;
      const isKick = b % 4 === 0 || (preset === 'vlog-upbeat' && b % 4 === 2);
      const isSnare = b % 4 === 2 && preset !== 'cinema-pulse';

      if (isKick) {
        const osc = offline.createOscillator();
        const g = offline.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(125, t);
        osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        g.gain.setValueAtTime(0.32, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(g);
        g.connect(offline.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      }

      if (isSnare) {
        const src = offline.createBufferSource();
        src.buffer = hatBuf;
        const hp = offline.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = 1800;
        const g = offline.createGain();
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        src.connect(hp);
        hp.connect(g);
        g.connect(offline.destination);
        src.start(t);
      }

      for (let sub = 0; sub < 2; sub++) {
        const ht = t + sub * (beatDur * 0.5);
        if (ht >= duration) continue;
        const src = offline.createBufferSource();
        src.buffer = hatBuf;
        const hp = offline.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6500;
        const g = offline.createGain();
        g.gain.setValueAtTime(sub === 0 ? 0.055 : 0.032, ht);
        src.connect(hp);
        hp.connect(g);
        g.connect(offline.destination);
        src.start(ht);
      }

      if (b % 2 === 0 || preset === 'mediterranean-groove') {
        const chord = chords[Math.floor(b / 4) % chords.length];
        const note = chord[(b * 2) % chord.length] * 2;
        const osc = offline.createOscillator();
        const g = offline.createGain();
        osc.type = 'triangle';
        osc.frequency.value = note;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.05, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, t + beatDur * 0.85);
        osc.connect(g);
        g.connect(masterFilter);
        osc.start(t);
        osc.stop(Math.min(duration, t + beatDur));
      }
    }

    return offline.startRendering();
  }

  public async previewAsset(asset: { src?: string; synthPresetId?: SynthAudioPresetId }): Promise<void> {
    this.stopPreview();
    const ctx = this.ensureContext();
    const buffer = await this.getBufferForClip(asset);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.7;
    src.connect(g);
    g.connect(ctx.destination);
    src.start(0);
    src.onended = () => {
      if (this.previewSource === src) {
        this.previewSource = null;
      }
    };
    this.previewSource = src;
  }

  public stopPreview(): void {
    if (this.previewSource) {
      try {
        this.previewSource.stop();
        this.previewSource.disconnect();
      } catch {
        // already stopped
      }
      this.previewSource = null;
    }
  }

  public stopTimelineAudio(): void {
    this.activeNodes.forEach(({ source, nodes, cleanups }) => {
      cleanups.forEach((fn) => fn());
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignore
      }
      nodes.forEach((n) => {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      });
    });
    this.activeNodes = [];
  }

  private getPitchMultiplier(effect?: AudioFxSettings['voiceEffect']): number {
    switch (effect) {
      case 'frontman':
        return 0.81;
      case 'demon':
        return 0.72;
      case 'deep':
        return 0.84;
      case 'anonymous':
        return 0.87;
      case 'high':
        return 1.32;
      default:
        return 1;
    }
  }

  public async prepareTimelineAudio(
    clips: TimelineClip[],
    tracks: TrackSettings,
    fromTime: number
  ): Promise<Array<{ clip: TimelineClip; playBuffer: AudioBuffer; usedOfflineIsolation: boolean }>> {
    if (tracks.audio.muted) return [];
    this.ensureContext();
    const audioClips = clips.filter((c) => c.track === 'audio' && !c.muted && c.start + c.duration > fromTime);
    if (audioClips.length === 0) return [];

    const prepared: Array<{
      clip: TimelineClip;
      playBuffer: AudioBuffer;
      usedOfflineIsolation: boolean;
    }> = [];

    for (const clip of audioClips) {
      const rawBuffer = await this.getBufferForClip(clip);
      if (!rawBuffer) continue;

      const fx = clip.audioFx;
      let playBuffer = rawBuffer;
      let usedOfflineIsolation = false;

      if (fx?.denoise) {
        const strength = Math.round(fx.denoiseStrength ?? 82);
        const isoKey = `${clip.src || clip.synthPresetId || clip.id}|iso:${strength}`;
        let cachedIso = this.isolatedCache.get(isoKey);
        if (!cachedIso) {
          cachedIso = this.isolateSpeakerBuffer(rawBuffer, strength);
          if (this.isolatedCache.size > 24) {
            const firstKey = this.isolatedCache.keys().next().value;
            if (firstKey) this.isolatedCache.delete(firstKey);
          }
          this.isolatedCache.set(isoKey, cachedIso);
        }
        playBuffer = cachedIso;
        usedOfflineIsolation = true;
      }

      prepared.push({ clip, playBuffer, usedOfflineIsolation });
    }

    return prepared;
  }

  public schedulePreparedTimelineAudio(
    prepared: Array<{ clip: TimelineClip; playBuffer: AudioBuffer; usedOfflineIsolation: boolean }>,
    fromTime: number,
    destinationNode?: AudioNode
  ): void {
    this.stopTimelineAudio();
    if (prepared.length === 0) return;

    const ctx = this.ensureContext();
    const dest = destinationNode || this.masterGain || ctx.destination;
    // Capture shared AudioContext anchor synchronously with zero async delay
    const now = ctx.currentTime;

    for (const { clip, playBuffer, usedOfflineIsolation } of prepared) {
      const fx = clip.audioFx;
      const source = ctx.createBufferSource();
      source.buffer = playBuffer;

      const clipSpeed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const pitchMult = this.getPitchMultiplier(fx?.voiceEffect);
      source.playbackRate.value = Math.max(0.25, Math.min(4, clipSpeed * pitchMult));

      const gain = ctx.createGain();
      const targetVol = Math.max(0, Math.min(2, clip.volume));

      const delay = Math.max(0, clip.start - fromTime);
      const offsetInClip = Math.max(0, fromTime - clip.start);
      const mediaOffset = ((clip.trimStart || 0) + offsetInClip * clipSpeed) % Math.max(0.1, playBuffer.duration);
      const remainingDuration = Math.max(0.05, clip.duration - offsetInClip);

      const startAt = now + delay;
      const endAt = startAt + remainingDuration;

      const fadeIn = Math.min(clip.fadeIn || 0, clip.duration * 0.45);
      const fadeOut = Math.min(clip.fadeOut || 0, clip.duration * 0.45);

      if (offsetInClip < fadeIn && fadeIn > 0.01) {
        const progress = offsetInClip / fadeIn;
        gain.gain.setValueAtTime(Math.max(0.001, targetVol * progress), startAt);
        gain.gain.linearRampToValueAtTime(targetVol, startAt + (fadeIn - offsetInClip));
      } else {
        gain.gain.setValueAtTime(targetVol, startAt);
      }

      if (fadeOut > 0.01 && endAt - fadeOut > startAt) {
        gain.gain.setValueAtTime(targetVol, endAt - fadeOut);
        gain.gain.linearRampToValueAtTime(0.001, endAt);
      }

      // Route through real-time Web Audio DSP chain (skip live gate if sample-accurate isolation already ran)
      const { nodes: dspNodes, cleanups } = this.connectAudioFxChain(ctx, source, gain, fx, {
        skipLiveGate: usedOfflineIsolation,
      });
      gain.connect(dest);

      try {
        source.loop = Boolean(clip.synthPresetId && !clip.synthPresetId.startsWith('sfx-'));
        source.start(startAt, mediaOffset);
        source.stop(endAt);
        this.activeNodes.push({ source, nodes: [gain, ...dspNodes], cleanups });
      } catch {
        cleanups.forEach((fn) => fn());
      }
    }
  }

  public async startTimelineAudio(
    clips: TimelineClip[],
    tracks: TrackSettings,
    fromTime: number,
    destinationNode?: AudioNode
  ): Promise<void> {
    this.stopTimelineAudio();
    const prepared = await this.prepareTimelineAudio(clips, tracks, fromTime);
    this.schedulePreparedTimelineAudio(prepared, fromTime, destinationNode);
  }

  /**
   * Analyzes decoded AudioBuffer (or media audio stream via AudioBuffer) using
   * 25ms RMS energy onset flux & adaptive local peak picking to detect real musical beats.
   */
  public async detectBeatsForClip(
    clip: {
      src?: string;
      synthPresetId?: SynthAudioPresetId;
      trimStart?: number;
      duration: number;
      speed?: number;
    },
    sensitivity: 'low' | 'medium' | 'high' = 'medium'
  ): Promise<number[]> {
    const buffer = await this.getBufferForClip(clip);
    if (!buffer || buffer.length < 256) return [];

    const sr = buffer.sampleRate;
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;

    const speed = Math.max(0.25, clip.speed || 1);
    const trimStart = Math.max(0, clip.trimStart || 0);
    const srcSpan = Math.min(buffer.duration - trimStart, clip.duration * speed);
    if (srcSpan < 0.25) return [];

    const startSample = Math.max(0, Math.floor(trimStart * sr));
    const endSample = Math.min(buffer.length, Math.floor((trimStart + srcSpan) * sr));
    const winSec = 0.025; // 25ms frames
    const winSamples = Math.max(64, Math.floor(sr * winSec));
    const step = Math.max(1, Math.floor(winSamples / 28)); // sample stride for ultra-fast mobile analysis
    const totalFrames = Math.floor((endSample - startSample) / winSamples);
    if (totalFrames < 4) return [];

    const rms = new Float32Array(totalFrames);
    for (let f = 0; f < totalFrames; f++) {
      const fStart = startSample + f * winSamples;
      let sum = 0;
      let count = 0;
      for (let i = fStart; i < fStart + winSamples && i < endSample; i += step) {
        const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
        sum += s * s;
        count++;
      }
      rms[f] = count > 0 ? Math.sqrt(sum / count) : 0;
    }

    // Positive onset energy flux
    const flux = new Float32Array(totalFrames);
    for (let f = 1; f < totalFrames; f++) {
      const diff = rms[f] - rms[f - 1];
      flux[f] = diff > 0 ? diff : 0;
    }

    const stdMult = sensitivity === 'low' ? 1.55 : sensitivity === 'high' ? 0.75 : 1.1;
    const minGapSec = sensitivity === 'low' ? 0.42 : sensitivity === 'high' ? 0.22 : 0.3;
    const halfWinFrames = Math.max(4, Math.round(0.6 / winSec));

    const beats: number[] = [];
    let lastBeatClipSec = -1;

    for (let f = 1; f < totalFrames - 1; f++) {
      if (flux[f] <= flux[f - 1] || flux[f] < flux[f + 1]) continue;

      const wStart = Math.max(0, f - halfWinFrames);
      const wEnd = Math.min(totalFrames - 1, f + halfWinFrames);
      let mean = 0;
      const len = wEnd - wStart + 1;
      for (let j = wStart; j <= wEnd; j++) mean += flux[j];
      mean /= len;

      let variance = 0;
      for (let j = wStart; j <= wEnd; j++) {
        const d = flux[j] - mean;
        variance += d * d;
      }
      const std = Math.sqrt(variance / len);
      const threshold = Math.max(0.004, mean + stdMult * std);

      if (flux[f] > threshold) {
        const srcSec = f * winSec;
        const clipSec = Number((srcSec / speed).toFixed(2));
        if (
          clipSec >= 0.08 &&
          clipSec <= clip.duration - 0.05 &&
          (lastBeatClipSec < 0 || clipSec - lastBeatClipSec >= minGapSec)
        ) {
          beats.push(clipSec);
          lastBeatClipSec = clipSec;
          if (beats.length >= 120) break;
        }
      }
    }

    return beats;
  }
}

export const audioEngine = new StudioAudioEngine();
