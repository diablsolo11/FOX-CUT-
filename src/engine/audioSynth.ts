import { SynthAudioPresetId, TimelineClip, TrackSettings } from '../types/editor';

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeSources: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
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
        : preset === 'cinema-pulse'
        ? 18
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

    // Musical procedural loops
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
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
        [164.81, 196.0, 246.94, 329.63], // Em7
      ],
      'mediterranean-groove': [
        [293.66, 349.23, 440.0], // Dm
        [261.63, 329.63, 392.0], // C
        [233.08, 293.66, 349.23], // Bb
        [220.0, 277.18, 329.63], // A
      ],
      'vlog-upbeat': [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 349.23], // F
        [196.0, 246.94, 293.66, 392.0], // G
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

    // Warm electric piano / pad chords every 4 beats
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

    // Soft rhythmic bass & percussion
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

      // Soft hi-hat on 8th notes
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

      // Pluck melody note on select beats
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
    this.activeSources.forEach(({ source, gain }) => {
      try {
        source.stop();
        source.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeSources = [];
  }

  public async startTimelineAudio(
    clips: TimelineClip[],
    tracks: TrackSettings,
    fromTime: number,
    destinationNode?: AudioNode
  ): Promise<void> {
    this.stopTimelineAudio();
    if (tracks.audio.muted) return;

    const ctx = this.ensureContext();
    const dest = destinationNode || this.masterGain || ctx.destination;
    const audioClips = clips.filter((c) => c.track === 'audio' && !c.muted);
    const now = ctx.currentTime;

    for (const clip of audioClips) {
      const clipEnd = clip.start + clip.duration;
      if (clipEnd <= fromTime) continue;

      const buffer = await this.getBufferForClip(clip);
      if (!buffer) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.max(0.25, Math.min(4, clip.speed || 1));

      const gain = ctx.createGain();
      const targetVol = Math.max(0, Math.min(2, clip.volume));

      const delay = Math.max(0, clip.start - fromTime);
      const offsetInClip = Math.max(0, fromTime - clip.start);
      const mediaOffset = ((clip.trimStart || 0) + offsetInClip * clip.speed) % Math.max(0.1, buffer.duration);
      const remainingDuration = Math.max(0.05, clip.duration - offsetInClip);

      const startAt = now + delay;
      const endAt = startAt + remainingDuration;

      // Apply fade-in / fade-out envelopes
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

      source.connect(gain);
      gain.connect(dest);

      try {
        source.loop = Boolean(clip.synthPresetId && !clip.synthPresetId.startsWith('sfx-'));
        source.start(startAt, mediaOffset, remainingDuration);
        this.activeSources.push({ source, gain });
      } catch {
        // invalid start range
      }
    }
  }
}

export const audioEngine = new StudioAudioEngine();
