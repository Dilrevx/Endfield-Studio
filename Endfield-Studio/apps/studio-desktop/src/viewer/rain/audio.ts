// A local, opt-in rain bed, without network or microphone access.
export function rainSound() {
  const context = new AudioContext();
  const length = context.sampleRate * 6;
  const data = context.createBuffer(2, length, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const samples = data.getChannelData(c);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const noise = Math.random() * 2 - 1;
      low = 0.947 * low + 0.053 * noise;
      samples[i] =
        (low * 1.9 + noise * 0.148) * (0.86 + 0.13 * Math.sin((i * 2 * Math.PI) / length));
    }
    for (let i = 0; i < 61; i++) {
      const start = Math.floor(Math.random() * (length - 700));
      const freq = 0.22 + Math.random() * 0.48;
      for (let j = 0; j < 700; j++)
        samples[start + j] += 0.13 * Math.exp(-j / 153) * Math.sin(j * freq);
    }
  }
  const source = context.createBufferSource();
  source.buffer = data;
  source.loop = true;
  const level = context.createGain();
  level.gain.value = 0;
  source.connect(level);
  level.connect(context.destination);
  source.start();
  return {
    async start() {
      await context.resume();
      level.gain.setTargetAtTime(0.17, context.currentTime, 0.12);
    },
    dispose() {
      source.stop();
      void context.close();
    },
  };
}
