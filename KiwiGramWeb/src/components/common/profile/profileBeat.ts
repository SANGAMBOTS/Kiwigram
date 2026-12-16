import { ensureAudioContext, getCurrentTrackAnalyser } from '../../../util/audioPlayback/audioAnalyser';
import { getState } from '../../../util/audioPlayback/playbackController';
import { peek } from '../../../util/audioPlayback/mediaPool';
import type { ProfileOptions } from './kiwiOptions';

// Read the most recent 32 ms of PCM. Separate low-frequency energy from sharp percussion.
export function bands(samples: Float32Array, rate: number) {
  const start = Math.max(0, samples.length - Math.round(rate * 0.032));
  const alpha = 1 - Math.exp(-2 * Math.PI * 165 / rate);
  let low = samples[start];
  let bass = 0;
  let highs = 0;
  let previous = samples[start];
  for (let i = start; i < samples.length; i++) {
    const x = samples[i];
    low += alpha * (x - low);
    bass += low * low;
    highs += (x - previous) ** 2;
    previous = x;
  }
  const count = samples.length - start;
  return [Math.sqrt(bass / count), Math.sqrt(highs / count)];
}

export function createDetector() {
  let bassAvg = 0;
  let highAvg = 0;
  let lastBass = 0;
  let lastHigh = 0;
  let last = -Infinity;
  let hit = -Infinity;
  let strength = 0;
  return (now: number, bass: number, high: number, sensitivity: number, delay: number) => {
    const dt = now - last;
    if (dt > 400 || dt < 0) {
      lastBass = bassAvg = bass;
      lastHigh = highAvg = high;
      hit = -Infinity;
    }
    last = now;
    const kick = (bass - lastBass) / (0.014 + Math.max(lastBass, bassAvg));
    const drum = (high - lastHigh) / (0.009 + Math.max(lastHigh, highAvg));
    const impact = Math.max(kick, drum * 0.65) * sensitivity;
    const blend = 1 - Math.exp(-Math.max(0, dt) / 230);
    bassAvg += (bass - bassAvg) * blend;
    highAvg += (high - highAvg) * blend;
    lastBass = bass;
    lastHigh = high;
    if (impact > 0.33 && now - hit >= 135 && (bass > 0.018 || high > 0.012)) {
      hit = now;
      strength = Math.min(1, 0.42 + impact * 0.65);
    }
    const age = now - hit - Math.max(0, delay);
    return age < 0 || age > 350 ? 0 : strength * Math.exp(-age / 104);
  };
}

let detector = createDetector();
let source: AnalyserNode | undefined;
let samples = new Float32Array(2048);
let lastFrame = -1;
let energy = 0;
let previousTime = -1;
let prepared = false;

function prepare() {
  if (getState().mediaType === 'audio') ensureAudioContext();
}
window.addEventListener('kiwi-music-start', prepare);
window.addEventListener('pointerdown', prepare, { passive: true });

export function sampleBeat(now: number, config: ProfileOptions) {
  const { mediaType, trackKey, isPlaying } = getState();
  if (!config.music_dance || mediaType !== 'audio' || !trackKey || !isPlaying) {
    prepared = false;
    previousTime = -1;
    return 0;
  }
  if (lastFrame === now) return energy;
  lastFrame = now;
  energy = 0;
  if (!prepared) {
    prepare();
    prepared = true;
  }
  const audio = peek(trackKey);
  if (!audio || audio.paused || audio.seeking || audio.readyState < 2) return 0;
  const time = audio.currentTime * 1000;
  try {
    const analyser = getCurrentTrackAnalyser();
    if (!analyser) return 0;
    if (source !== analyser || previousTime < 0 || time < previousTime || time - previousTime > 400) {
      source = analyser;
      samples = new Float32Array(analyser.fftSize);
      detector = createDetector();
    }
    previousTime = time;
    analyser.getFloatTimeDomainData(samples);
    const [bass, high] = bands(samples, analyser.context.sampleRate);
    const context = analyser.context as AudioContext;
    const latency = ((context.outputLatency || 0) + (context.baseLatency || 0)) * 1000;
    const offset = Math.min(150, latency) - 24 + [0, -80, -40, 40, 80][config.beat_off];
    const speed = audio.playbackRate || 1;
    energy = detector(time / speed, bass, high, [0.68, 1, 1.38, 1.85][config.beat_sens], offset);
  } catch { return 0; }
  return energy;
}
