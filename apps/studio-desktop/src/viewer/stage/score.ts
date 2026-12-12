import { randomSeries } from './objects';
import { presets, type Mode } from './sequence';

// Render the two original sound beds once, in memory. No audio device until user input.
function compose(ctx: AudioContext, mode: Mode) {
  const rate = 22050,
    day = mode === 'daily';
  const length = presets[mode].duration;
  const buffer = ctx.createBuffer(2, rate * length, rate);
  const left = buffer.getChannelData(0),
    right = buffer.getChannelData(1);
  const rand = randomSeries(37);
  function chime(at: number, midi: number, amp: number, tail: number, pan: number) {
    const step = (2 * Math.PI * 440 * Math.pow(2, (midi - 69) / 12)) / rate;
    const start = Math.floor(at * rate);
    for (let i = 0; i < tail * rate; i++) {
      const j = (start + i) % left.length;
      const u = i / (tail * rate);
      const env = Math.min(1, i / 750) * Math.pow(1 - u, 4) * amp;
      const tone =
        env *
        (Math.sin(step * i) + 0.29 * Math.sin(step * i * 2.003) + 0.13 * Math.sin(step * i * 3.99));
      left[j] += tone * (1 - pan);
      right[j] += tone * pan;
    }
  }
  let wind = 0;
  for (let i = 0; i < left.length; i++) {
    wind = 0.974 * wind + 0.026 * (rand() - 0.5);
    left[i] = right[i] = wind * (0.31 + 0.15 * Math.sin(((i / rate) * 2 * Math.PI) / 10));
  }
  if (day) {
    for (const beat of [1, 9, 17, 38, 45, 52]) {
      chime(beat, 82, 0.075, 2, 0.35);
      chime(beat + 0.31, 87, 0.05, 2.4, 0.65);
    }
  } else {
    [50, 45, 47, 43, 40, 45].forEach((bass, b) => {
      const at = b * 5;
      chime(at, bass, 0.27, 6, 0.5);
      chime(at, bass + 7, 0.14, 6, 0.6);
      const pattern = [
        [74, 78, 81, 85, 81, 76],
        [73, 76, 81, 83, 81, 76],
        [71, 74, 78, 81, 78, 74],
        [71, 74, 79, 81, 79, 74],
        [76, 79, 83, 86, 83, 79],
        [81, 76, 73, 69, 73, 76],
      ][b];
      pattern.forEach((note, i) =>
        chime(at + i * 0.625, note, i === 0 ? 0.18 : 0.112, 3.5, 0.23 + rand() * 0.54),
      );
      chime(at, pattern[0] + 12, 0.07, 2.3, 0.48);
    });
  }
  return buffer;
}

export class Score {
  private ctx?: AudioContext;
  private source?: AudioBufferSourceNode;
  private bank = new Map<Mode, AudioBuffer>();
  private track?: AudioBuffer;
  private sent = 0;
  private start = 0;
  private request = 0;
  private disposed = false;
  enabled = false;
  label = '';
  unlock() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => {
      this.enabled = false;
    });
  }
  async replace(file?: File) {
    const request = ++this.request;
    let buffer;
    if (file) {
      this.unlock();
      buffer = await this.ctx!.decodeAudioData(await file.arrayBuffer());
    }
    if (request !== this.request || this.disposed) return;
    this.stop();
    this.track = buffer;
    this.label = file?.name ?? '';
  }
  sync(mode: Mode, time: number, playing: boolean, speed: number, original: boolean) {
    const ctx = this.ctx;
    if (!ctx || !playing || !this.enabled || (original && !this.track)) {
      this.stop();
      return;
    }
    if (
      this.source &&
      this.source.playbackRate.value === speed &&
      Math.abs(this.sent + (ctx.currentTime - this.start) * speed - time) < 0.12
    )
      return;
    this.stop();
    if (!this.track && !this.bank.has(mode)) this.bank.set(mode, compose(ctx, mode));
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = this.track ? 0.48 : 0.8;
    src.buffer = this.track ?? this.bank.get(mode)!;
    src.loop = true;
    src.playbackRate.value = speed;
    src.connect(gain).connect(ctx.destination);
    this.start = ctx.currentTime;
    this.sent = time;
    src.start(0, time % src.buffer.duration);
    this.source = src;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
  }
  stop() {
    this.source?.stop();
    this.source = undefined;
  }
  dispose() {
    this.disposed = true;
    this.stop();
    void this.ctx?.close();
    this.bank.clear();
  }
}
