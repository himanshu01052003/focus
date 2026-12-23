let context;
let ambient;
let interval;

export function unlockSound() {
  try {
    context ||= new AudioContext();
    if (context.state === 'suspended') context.resume().catch(() => {});
  } catch { /* A desktop notification remains available. */ }
}

function tone(hz, time, duration, volume, shape = 'sine', slide) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = shape;
  oscillator.frequency.setValueAtTime(hz, time);
  if (slide) oscillator.frequency.exponentialRampToValueAtTime(slide, time + duration);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), time + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(time);
  oscillator.stop(time + duration);
}

const notes = {
  bell: [[659, 0, 0.6], [880, 0.16, 0.65], [1174, 0.28, 0.8]],
  bird: [[1750, 0, 0.16, 'sine', 2400], [2300, 0.21, 0.19, 'sine', 1540]],
  digital: [[920, 0, 0.13, 'triangle'], [920, 0.18, 0.13, 'triangle'], [920, 0.36, 0.13, 'triangle']],
  kitchen: [[630, 0, 0.29, 'triangle'], [860, 0, 0.48, 'triangle'], [670, 0.3, 0.35, 'triangle']],
  wood: [[420, 0, 0.12, 'triangle', 220], [500, 0.18, 0.18, 'triangle', 280]]
};

export function playAlarm(name, volume, repeats = 1) {
  if (!notes[name] || !volume) return;
  unlockSound();
  if (!context) return;
  for (let i = 0; i < repeats; i++) {
    const base = context.currentTime + 0.03 + i * 1.2;
    for (const [freq, offset, length, shape, slide] of notes[name]) {
      tone(freq, base + offset, length, volume / 380, shape, slide);
    }
  }
}

export function stopAmbient() {
  clearInterval(interval);
  if (ambient) {
    ambient.stop();
    ambient.disconnect();
    ambient = null;
  }
}

export function startAmbient(name, volume) {
  stopAmbient();
  if (name === 'none' || !volume) return;
  unlockSound();
  if (!context) return;
  if (name === 'fast' || name === 'slow') {
    const click = () => tone(760, context.currentTime + 0.01, 0.045, volume / 1000, 'triangle', 395);
    click();
    interval = setInterval(click, name === 'fast' ? 520 : 1000);
    return;
  }
  const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  const data = buffer.getChannelData(0);
  let previous = 0;
  for (let index = 0; index < data.length; index++) {
    const white = Math.random() * 2 - 1;
    previous = (previous + 0.02 * white) / 1.02;
    data[index] = name === 'brown' ? previous * 3.5 : white * 0.3;
  }
  ambient = context.createBufferSource();
  ambient.buffer = buffer;
  ambient.loop = true;
  const gain = context.createGain();
  gain.gain.value = volume / 150;
  ambient.connect(gain).connect(context.destination);
  ambient.start();
}
