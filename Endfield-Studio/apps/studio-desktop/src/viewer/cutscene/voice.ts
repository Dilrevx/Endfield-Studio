import { assetUrl } from './binding';

/** Fetch only when enabled. Seek from the scene clock, even if decoding finishes late. */
export class DialogueVoice {
  private ctx?: AudioContext;
  private buffers = new Map<string, AudioBuffer | null>();
  private source?: AudioBufferSourceNode;
  private key = '';
  private started = 0;
  enabled = false;
  failed = false;

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) return this.stop();
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => {
      this.failed = true;
    });
  }
  private stop() {
    this.source?.stop();
    this.source?.disconnect();
    this.source = undefined;
  }
  private async load(ctx: AudioContext, file: string) {
    this.buffers.set(file, null);
    try {
      const res = await fetch(await assetUrl('audio', file));
      if (!res.ok) throw new Error(String(res.status));
      const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
      if (this.ctx === ctx) this.buffers.set(file, buffer);
    } catch {
      this.failed = true;
    }
  }
  sync(file: string | null, offset: number, playing: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || !file || !playing) return this.stop();
    if (!this.buffers.has(file)) void this.load(ctx, file);
    const buffer = this.buffers.get(file);
    if (!buffer || offset >= buffer.duration) return this.stop();
    if (
      this.source &&
      file === this.key &&
      Math.abs(ctx.currentTime - this.started - offset) < 0.18
    )
      return;
    this.stop();
    this.key = file;
    this.started = ctx.currentTime - offset;
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.connect(ctx.destination);
    this.source.start(0, offset);
  }
  // Use the same decoded PCM and playhead as the dialogue, including paused seeks.
  openness(file: string | null, offset: number) {
    const buffer = file && this.buffers.get(file);
    if (!this.enabled || !buffer || offset < 0 || offset >= buffer.duration) return 0;
    return dialogueOpenness(buffer.getChannelData(0), buffer.sampleRate, offset);
  }
  dispose() {
    this.stop();
    void this.ctx?.close();
    this.ctx = undefined;
    this.buffers.clear();
  }
}

/** RMS over the next 40 ms. Keep quiet room tone below the noise gate. */
export function dialogueOpenness(input: Float32Array, rate: number, offset: number) {
  const start = Math.floor(offset * rate);
  const end = Math.min(input.length, start + Math.ceil(rate * 0.04));
  let energy = 0;
  for (let i = start; i < end; i += 4) energy += input[i] * input[i];
  return Math.min(
    0.85,
    Math.max(0, (Math.sqrt(energy / Math.max(1, Math.ceil((end - start) / 4))) - 0.008) * 5),
  );
}
