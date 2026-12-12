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
  dispose() {
    this.stop();
    void this.ctx?.close();
    this.ctx = undefined;
    this.buffers.clear();
  }
}
