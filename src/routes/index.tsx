import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Линиофон — рисуй линии, слышь музыку" },
      { name: "description", content: "Интерактивный холст: свободный рисунок звучит зацикленно, точки можно перетаскивать и менять ноту, длительность и тембр. Запись видео и аудио." },
      { property: "og:title", content: "Линиофон — рисуй линии, слышь музыку" },
      { property: "og:description", content: "Рисуйте линии, перетаскивайте точки для настройки звука и сохраняйте результат видео- или аудиофайлом." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Pt = { x: number; y: number };
type NotePt = { pi: number; x: number; y: number; angle: number; len: number };
type OscType = "sine" | "triangle" | "sawtooth" | "square" | "pulse" | "noise";

type SoundPreset = {
  id: string;
  name: string;
  hue: number;
  oscType: OscType;
  pulseWidth: number;
  filterFreq: number;
  filterQ: number;
  distortion: number;
  bitcrusher: number;
  delayTime: number;
  delayFeedback: number;
  volume: number;
};

type SonificationSettings = {
  bands: number;
  baseOctave: number; // 2-5 (C2-C5)
  oscType: OscType | "auto";
  volume: number;
  scanStep: number; // каждые N пикселей
  filterFreq: number;
  filterQ: number;
  delayTime: number;
  delayFeedback: number;
  minBrightness: number;
};

type ColorSlot = {
  id: number; on: boolean; color: string; tolerance: number; threshold: number;
  wave: "pulse12" | "pulse25" | "square" | "triangle" | "saw" | "noise";
  octave: number; detune: number; glide: number;
  filterType: "lowpass" | "bandpass" | "highpass"; cutoff: number; resonance: number;
  attack: number; arp: "off" | "up" | "down" | "random"; pan: number; volume: number;
};
const SLOT_BASE = { on: true, tolerance: 35, threshold: 20, detune: 0, glide: 0, filterType: "lowpass" as const, cutoff: 12000, resonance: 0.7, attack: 4, arp: "off" as const, pan: 0, volume: 1 };
const DEFAULT_SLOTS: ColorSlot[] = [
  { ...SLOT_BASE, id: 1, color: "#e04030", wave: "pulse25", octave: 0, pan: -0.3 },
  { ...SLOT_BASE, id: 2, color: "#30b050", wave: "triangle", octave: -1 },
  { ...SLOT_BASE, id: 3, color: "#3060e0", wave: "square", octave: 0, arp: "up", pan: 0.3 },
  { ...SLOT_BASE, id: 4, color: "#f0f0f0", wave: "noise", octave: 1, volume: 0.5 },
];
function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type Stroke = {
  pts: Pt[];
  presetId: string;
  notes: NotePt[];
};

const SCALE = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15, 17, 19, 21, 22, 24];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_SPACING = 38;
const HANDLE_R = 9;
const PIXEL_SIZE = 5;

const DEFAULT_PRESETS: SoundPreset[] = [
  { id: "sega-lead", name: "SEGA Lead", hue: 0, oscType: "sawtooth", pulseWidth: 0.5, filterFreq: 2000, filterQ: 5, distortion: 10, bitcrusher: 0, delayTime: 0.1, delayFeedback: 0.2, volume: 0.3 },
  { id: "nes-square", name: "NES Square", hue: 210, oscType: "square", pulseWidth: 0.5, filterFreq: 1500, filterQ: 2, distortion: 0, bitcrusher: 0, delayTime: 0, delayFeedback: 0, volume: 0.25 },
  { id: "gameboy-arp", name: "Game Boy Arp", hue: 120, oscType: "triangle", pulseWidth: 0.5, filterFreq: 1000, filterQ: 3, distortion: 0, bitcrusher: 0, delayTime: 0.15, delayFeedback: 0.3, volume: 0.28 },
  { id: "chiptune-bass", name: "Chiptune Bass", hue: 280, oscType: "square", pulseWidth: 0.25, filterFreq: 400, filterQ: 8, distortion: 15, bitcrusher: 0, delayTime: 0.05, delayFeedback: 0.1, volume: 0.35 },
  { id: "8bit-noise", name: "8-bit Noise", hue: 50, oscType: "noise", pulseWidth: 0.5, filterFreq: 3000, filterQ: 1, distortion: 0, bitcrusher: 4, delayTime: 0, delayFeedback: 0, volume: 0.2 },
  { id: "pulse-wave", name: "Pulse Wave", hue: 170, oscType: "pulse", pulseWidth: 0.3, filterFreq: 1200, filterQ: 4, distortion: 8, bitcrusher: 0, delayTime: 0.2, delayFeedback: 0.25, volume: 0.27 },
];

const DEFAULT_SONIFICATION: SonificationSettings = {
  bands: 30,
  baseOctave: 2,
  oscType: "auto",
  volume: 0.12,
  scanStep: 2,
  filterFreq: 12000,
  filterQ: 0.7,
  delayTime: 0,
  delayFeedback: 0,
  minBrightness: 20,
};

function makeDistortionCurve(amount: number) {
  const k = typeof amount === "number" ? amount : 50;
  const n_samples = 44100;
  const curve = new Float32Array(n_samples);
  const deg = Math.PI / 180;
  for (let i = 0; i < n_samples; ++i) {
    const x = (i * 2) / n_samples - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function createPulseWave(ctx: AudioContext, pulseWidth: number): PeriodicWave {
  const real = new Float32Array(64);
  const imag = new Float32Array(64);
  for (let n = 1; n < 64; n++) {
    imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * pulseWidth);
  }
  return ctx.createPeriodicWave(real, imag);
}

function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const bufferSize = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function refreshNotes(s: Stroke) {
  let prevIdx = 0;
  for (const n of s.notes) {
    const p = s.pts[n.pi];
    if (!p) continue;
    n.x = p.x;
    n.y = p.y;
    let len = 0;
    for (let i = prevIdx + 1; i <= n.pi; i++) {
      const a = s.pts[i - 1]!;
      const b = s.pts[i]!;
      len += Math.hypot(b.x - a.x, b.y - a.y);
    }
    n.len = Math.max(8, len);
    const a = s.pts[Math.max(0, n.pi - 1)]!;
    n.angle = (Math.atan2(-(p.y - a.y), p.x - a.x) * 180) / Math.PI;
    prevIdx = n.pi;
  }
}

function buildNotes(pts: Pt[]): NotePt[] {
  const notes: NotePt[] = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    acc += Math.hypot(b.x - a.x, b.y - a.y);
    if (acc >= NOTE_SPACING || i === pts.length - 1) {
      notes.push({
        pi: i, x: b.x, y: b.y,
        angle: (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI,
        len: acc,
      });
      acc = 0;
    }
  }
  return notes;
}

function Index() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const currentRef = useRef<Stroke | null>(null);
  const lastSoundPtRef = useRef<Pt | null>(null);
  const playheadRef = useRef(0);
  const playingRef = useRef(true);
  const loopSecRef = useRef(6);
  const modeRef = useRef<"draw" | "edit">("draw");
  const flashRef = useRef<Map<string, number>>(new Map());
  const dragRef = useRef<{ si: number; ni: number } | null>(null);
  const hoverRef = useRef<{ si: number; ni: number } | null>(null);

  const audioRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const recDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const videoRecRef = useRef<MediaRecorder | null>(null);
  const audioRecRef = useRef<MediaRecorder | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);

  const [presets, setPresets] = useState<SoundPreset[]>(DEFAULT_PRESETS);
  const [currentPresetId, setCurrentPresetId] = useState(DEFAULT_PRESETS[0]?.id ?? "");
  const [showSettings, setShowSettings] = useState(false);

  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [imageSonification, setImageSonification] = useState(false);
  const [sonSettings, setSonSettings] = useState<SonificationSettings>(DEFAULT_SONIFICATION);
  const [showSonSettings, setShowSonSettings] = useState(false);
  const lastSonifyXRef = useRef(-1);

  const [mode, setMode] = useState<"draw" | "edit">("draw");
  const [playing, setPlaying] = useState(true);
  const [loopSec, setLoopSec] = useState(6);
  const [last, setLast] = useState<string | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [recVideo, setRecVideo] = useState(false);
  const [recAudio, setRecAudio] = useState(false);
  const [videoFile, setVideoFile] = useState<{ url: string; name: string } | null>(null);
  const [audioFile, setAudioFile] = useState<{ url: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const presetsRef = useRef(presets);
  useEffect(() => { presetsRef.current = presets; }, [presets]);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { loopSecRef.current = loopSec; }, [loopSec]);
  useEffect(() => { modeRef.current = mode; }, [mode]);

  const [slots, setSlots] = useState<ColorSlot[]>(DEFAULT_SLOTS);
  const slotsRef = useRef(slots);
  useEffect(() => { slotsRef.current = slots; }, [slots]);
  const [pickSlot, setPickSlot] = useState<number | null>(null);
  const sonSettingsRef = useRef(sonSettings);
  useEffect(() => { sonSettingsRef.current = sonSettings; }, [sonSettings]);

  const currentPreset = presets.find(p => p.id === currentPresetId) ?? presets[0] ?? DEFAULT_PRESETS[0]!;

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0.28;
      const recDest = ctx.createMediaStreamDestination();
      master.connect(ctx.destination);
      master.connect(recDest);
      audioRef.current = ctx;
      masterRef.current = master;
      recDestRef.current = recDest;
      noiseBufferRef.current = createNoiseBuffer(ctx);
    }
    if (audioRef.current.state === "suspended") void audioRef.current.resume();
    return audioRef.current;
  }, []);

  const playNote = useCallback(
    (n: Omit<NotePt, "pi">, preset: SoundPreset, silentLabel = false) => {
      const ctx = ensureAudio();
      const master = masterRef.current;
      const canvas = canvasRef.current;
      if (!master || !canvas) return;

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const idx = Math.round((1 - n.y / h) * (SCALE.length - 1));
      const semitone = SCALE[Math.max(0, Math.min(SCALE.length - 1, idx))] ?? 0;
      const freq = 174.61 * Math.pow(2, semitone / 12);
      const dur = Math.min(2.2, 0.18 + (n.len / Math.max(w, 1)) * 3.2);
      const now = ctx.currentTime;

      let sourceNode: AudioNode;
      if (preset.oscType === "noise") {
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBufferRef.current!;
        noise.loop = true;
        sourceNode = noise;
        noise.start(now);
        noise.stop(now + dur + 0.05);
      } else if (preset.oscType === "pulse") {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(createPulseWave(ctx, preset.pulseWidth));
        osc.frequency.setValueAtTime(freq, now);
        sourceNode = osc;
        osc.start(now);
        osc.stop(now + dur + 0.05);
      } else {
        const osc = ctx.createOscillator();
        osc.type = preset.oscType as OscillatorType;
        osc.frequency.setValueAtTime(freq, now);
        sourceNode = osc;
        osc.start(now);
        osc.stop(now + dur + 0.05);
      }

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(preset.filterFreq, now);
      filter.Q.value = preset.filterQ;

      const distortion = ctx.createWaveShaper();
      if (preset.distortion > 0) {
        distortion.curve = makeDistortionCurve(preset.distortion);
        distortion.oversample = "4x";
      }

      const gain = ctx.createGain();
      const peak = preset.volume * (0.5 + Math.min(0.5, n.len / 1600));
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, (n.x / Math.max(w, 1)) * 2 - 1));

      let delayNode: DelayNode | null = null;
      let feedbackNode: GainNode | null = null;
      if (preset.delayTime > 0 && preset.delayFeedback > 0) {
        delayNode = ctx.createDelay(1.5);
        delayNode.delayTime.value = preset.delayTime;
        feedbackNode = ctx.createGain();
        feedbackNode.gain.value = preset.delayFeedback;
        delayNode.connect(feedbackNode);
        feedbackNode.connect(delayNode);
      }

      sourceNode.connect(filter);
      if (preset.distortion > 0) {
        filter.connect(distortion);
        distortion.connect(gain);
      } else {
        filter.connect(gain);
      }
      gain.connect(pan);
      pan.connect(master);

      if (delayNode && feedbackNode) {
        gain.connect(delayNode);
        delayNode.connect(master);
      }

      if (!silentLabel)
        setLast(`${NOTE_NAMES[(3 + semitone) % 12]} · ${dur.toFixed(2)} с · ${preset.name}`);
    },
    [ensureAudio],
  );

  type SlotVoice = { g: GainNode; osc: OscillatorNode | null; bp: BiquadFilterNode | null; freq: number };
  type SlotBank = { voices: SlotVoice[]; filter: BiquadFilterNode; pan: StereoPannerNode; out: GainNode };
  const bankRef = useRef<{ key: string; slots: SlotBank[]; out: GainNode } | null>(null);
  const imgCacheRef = useRef<{ img: HTMLImageElement; w: number; h: number; data: Uint8ClampedArray } | null>(null);

  const getBank = useCallback((rows: number, octave: number, slots: ColorSlot[]) => {
    const ctx = ensureAudio();
    const master = masterRef.current!;
    const key = `${rows}:${octave}:` + slots.map((s) => `${s.wave}/${s.octave}/${s.detune}`).join("|");
    if (bankRef.current?.key === key) return bankRef.current;
    if (bankRef.current) {
      const old = bankRef.current.out;
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => old.disconnect(), 300);
    }
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(master);
    const steps = [0, 2, 4, 7, 9];
    const base = 32.7 * Math.pow(2, octave - 1);
    let noiseBuf: AudioBuffer | null = null;
    const built: SlotBank[] = slots.map((s) => {
      const filter = ctx.createBiquadFilter();
      const pan = ctx.createStereoPanner();
      const sOut = ctx.createGain();
      filter.connect(pan); pan.connect(sOut); sOut.connect(out);
      let noiseSrc: AudioBufferSourceNode | null = null;
      if (s.wave === "noise") {
        if (!noiseBuf) {
          noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
          const d = noiseBuf.getChannelData(0);
          let v = 0;
          for (let i = 0; i < d.length; i++) { if (i % 4 === 0) v = Math.random() * 2 - 1; d[i] = v; }
        }
        noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = noiseBuf; noiseSrc.loop = true; noiseSrc.start();
      }
      const pw = s.wave === "pulse12" ? 0.125 : s.wave === "pulse25" ? 0.25 : 0;
      const pwave = pw ? createPulseWave(ctx, pw) : null;
      const voices: SlotVoice[] = [];
      for (let r = 0; r < rows; r++) {
        const semis = 12 * Math.floor(r / 5) + (steps[r % 5] ?? 0) + 12 * s.octave;
        const freq = base * Math.pow(2, semis / 12) * Math.pow(2, s.detune / 1200);
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(filter);
        if (noiseSrc) {
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass"; bp.frequency.value = Math.min(15000, freq * 4); bp.Q.value = 6;
          noiseSrc.connect(bp); bp.connect(g);
          voices.push({ g, osc: null, bp, freq });
        } else {
          const o = ctx.createOscillator();
          if (pwave) o.setPeriodicWave(pwave);
          else o.type = s.wave === "saw" ? "sawtooth" : s.wave === "triangle" ? "triangle" : "square";
          o.frequency.value = freq;
          o.connect(g); o.start();
          voices.push({ g, osc: o, bp: null, freq });
        }
      }
      return { voices, filter, pan, out: sOut };
    });
    bankRef.current = { key, slots: built, out };
    return bankRef.current;
  }, [ensureAudio]);

  const muteBank = useCallback(() => {
    const bank = bankRef.current;
    const ctx = audioRef.current;
    if (bank && ctx) bank.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }, []);

  const ensureImgCache = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bgImage) return null;
    const w = Math.max(1, Math.floor(canvas.clientWidth));
    const h = Math.max(1, Math.floor(canvas.clientHeight));
    let cache = imgCacheRef.current;
    if (!cache || cache.img !== bgImage || cache.w !== w || cache.h !== h) {
      const off = document.createElement("canvas");
      off.width = w; off.height = h;
      const octx = off.getContext("2d", { willReadFrequently: true })!;
      octx.drawImage(bgImage, 0, 0, w, h);
      cache = { img: bgImage, w, h, data: octx.getImageData(0, 0, w, h).data };
      imgCacheRef.current = cache;
    }
    return cache;
  }, [bgImage]);

  // Сонификатор по каналам: каждый пиксель идёт в ближайший подходящий цветовой слот
  const sonifyColumn = useCallback(
    (canvasX: number) => {
      if (!bgImage || !imageSonification) return;
      const cache = ensureImgCache();
      if (!cache) return;
      const { w, h } = cache;
      const settings = sonSettingsRef.current;
      const slots = slotsRef.current;
      const rows = Math.max(4, settings.bands);
      const bank = getBank(rows, settings.baseOctave, slots);
      const ctx = audioRef.current!;
      const now = ctx.currentTime;
      bank.out.gain.setTargetAtTime(1, now, 0.01);
      const targets = slots.map((s) => hexToRgb(s.color));
      const x0 = Math.max(0, Math.min(w - 3, Math.floor(canvasX) - 1));
      const rowH = h / rows;
      const norm = 1 / Math.sqrt(rows);
      const arpStep = Math.floor(now / 0.06);
      slots.forEach((s, si) => {
        const sb = bank.slots[si]!;
        sb.filter.type = s.filterType;
        sb.filter.frequency.setTargetAtTime(s.cutoff, now, 0.02);
        sb.filter.Q.value = s.resonance;
        sb.pan.pan.setTargetAtTime(s.pan, now, 0.02);
        sb.out.gain.setTargetAtTime(s.on ? s.volume : 0, now, 0.02);
      });
      const acc = slots.map(() => new Float32Array(rows));
      const cnt = new Float32Array(rows);
      for (let r = 0; r < rows; r++) {
        const yTop = Math.max(0, Math.floor(h - (r + 1) * rowH));
        const yBot = Math.min(h, Math.floor(h - r * rowH));
        for (let y = yTop; y < yBot; y++) {
          for (let dx = 0; dx < 3; dx++) {
            const i = (y * w + x0 + dx) * 4;
            if ((cache.data[i + 3] ?? 0) < 30) continue;
            const R = cache.data[i] ?? 0, G = cache.data[i + 1] ?? 0, B = cache.data[i + 2] ?? 0;
            cnt[r]! += 1;
            const bright = (R + G + B) / 3;
            let best = -1, bestD = Infinity;
            for (let k = 0; k < slots.length; k++) {
              const sl = slots[k]!;
              if (!sl.on || bright < sl.threshold) continue;
              const t = targets[k]!;
              const d = Math.sqrt((R - t[0]) ** 2 + (G - t[1]) ** 2 + (B - t[2]) ** 2) / 441.7 * 100;
              if (d <= sl.tolerance && d < bestD) { bestD = d; best = k; }
            }
            if (best >= 0) {
              const sl = slots[best]!;
              acc[best]![r]! += (1 - bestD / (sl.tolerance + 0.001)) * 0.5 + 0.5 * (bright / 255);
            }
          }
        }
      }
      slots.forEach((s, si) => {
        const sb = bank.slots[si]!;
        const tc = 0.001 + s.attack / 1000;
        const ARP = s.arp === "up" ? [0, 4, 7, 12] : s.arp === "down" ? [12, 7, 4, 0] : s.arp === "random" ? [0, 7, 4, 12, 0, 12, 7, 4] : [0];
        const off = ARP[arpStep % ARP.length] ?? 0;
        const mul = Math.pow(2, off / 12);
        for (let r = 0; r < rows; r++) {
          const v = sb.voices[r]!;
          const e = cnt[r]! > 0 ? acc[si]![r]! / cnt[r]! : 0;
          v.g.gain.setTargetAtTime(e * settings.volume * 4 * norm, now, tc);
          const f = v.freq * mul;
          if (v.osc) v.osc.frequency.setTargetAtTime(f, now, 0.001 + s.glide / 1000);
          else if (v.bp) v.bp.frequency.setTargetAtTime(Math.min(15000, f * 4), now, 0.002);
        }
      });
    },
    [bgImage, imageSonification, getBank, ensureImgCache],
  );

  useEffect(() => {
    if (!bgImage || !imageSonification || !playing) muteBank();
  }, [bgImage, imageSonification, playing, muteBank]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let prevTime = performance.now();

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const drawStrokePixelated = (s: Stroke) => {
      if (s.pts.length < 2) return;
      const preset = presetsRef.current.find(p => p.id === s.presetId);
      if (!preset) return;
      ctx.fillStyle = `oklch(0.82 0.19 ${preset.hue})`;
      ctx.shadowBlur = 0;
      for (let i = 1; i < s.pts.length; i++) {
        const a = s.pts[i - 1]!;
        const b = s.pts[i]!;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.floor(dist / PIXEL_SIZE));
        for (let step = 0; step <= steps; step++) {
          const t = step / steps;
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          const px = Math.floor(x / PIXEL_SIZE) * PIXEL_SIZE;
          const py = Math.floor(y / PIXEL_SIZE) * PIXEL_SIZE;
          ctx.fillRect(px, py, PIXEL_SIZE, PIXEL_SIZE);
        }
      }
    };

    const render = (time: number) => {
      const dt = Math.min(0.1, (time - prevTime) / 1000);
      prevTime = time;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;

      if (bgImage) {
        ctx.drawImage(bgImage, 0, 0, w, h);
      } else {
        ctx.fillStyle = "oklch(0.19 0.03 265)";
        ctx.fillRect(0, 0, w, h);
      }

      ctx.lineWidth = 1;
      for (let i = 0; !bgImage && i < SCALE.length; i++) {
        const y = (i / (SCALE.length - 1)) * h;
        ctx.strokeStyle = `oklch(0.35 0.03 265 / ${i % 7 === 0 ? 0.6 : 0.25})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const prevX = playheadRef.current;
      let x = prevX;
      if (playingRef.current) {
        x = prevX + (w / loopSecRef.current) * dt;
        if (x >= w) x -= w;
      }
      playheadRef.current = x;

      if (playingRef.current) {
        const wrapped = x < prevX;
        for (let si = 0; si < strokesRef.current.length; si++) {
          const s = strokesRef.current[si]!;
          const preset = presetsRef.current.find(p => p.id === s.presetId);
          if (!preset) continue;
          for (let ni = 0; ni < s.notes.length; ni++) {
            const n = s.notes[ni]!;
            const hit = wrapped ? n.x >= prevX || n.x < x : n.x >= prevX && n.x < x;
            if (hit) {
              playNote(n, preset, true);
              flashRef.current.set(`${si}:${ni}`, time);
            }
          }
        }

        if (imageSonification && bgImage) {
          const currentX = Math.floor(x);
          if (currentX !== lastSonifyXRef.current) {
            sonifyColumn(currentX);
            lastSonifyXRef.current = currentX;
          }
        }
      }

      for (const s of strokesRef.current) drawStrokePixelated(s);
      if (currentRef.current) drawStrokePixelated(currentRef.current);

      for (const [key, t] of flashRef.current) {
        const age = (time - t) / 450;
        if (age >= 1) { flashRef.current.delete(key); continue; }
        const [siStr, niStr] = key.split(":");
        const s = strokesRef.current[Number(siStr)];
        const n = s?.notes[Number(niStr)];
        if (!n) continue;
        const preset = presetsRef.current.find(p => p.id === s!.presetId);
        if (!preset) continue;
        ctx.fillStyle = `oklch(0.95 0.15 ${preset.hue} / ${1 - age})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 4 + 14 * age, 0, Math.PI * 2);
        ctx.fill();
      }

      if (modeRef.current === "edit") {
        for (let si = 0; si < strokesRef.current.length; si++) {
          const s = strokesRef.current[si]!;
          const preset = presetsRef.current.find(p => p.id === s.presetId);
          if (!preset) continue;
          for (let ni = 0; ni < s.notes.length; ni++) {
            const n = s.notes[ni]!;
            const active = (dragRef.current?.si === si && dragRef.current?.ni === ni) || (hoverRef.current?.si === si && hoverRef.current?.ni === ni);
            ctx.beginPath();
            ctx.arc(n.x, n.y, active ? HANDLE_R + 3 : HANDLE_R, 0, Math.PI * 2);
            ctx.fillStyle = active ? "oklch(0.95 0.02 265 / 0.95)" : "oklch(0.25 0.03 265 / 0.9)";
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = `oklch(0.85 0.18 ${preset.hue})`;
            ctx.stroke();
          }
        }
      }

      ctx.strokeStyle = "oklch(0.95 0.02 265 / 0.75)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [playNote, bgImage, imageSonification, sonifyColumn]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const findHandle = (p: Pt) => {
    for (let si = strokesRef.current.length - 1; si >= 0; si--) {
      const s = strokesRef.current[si]!;
      for (let ni = 0; ni < s.notes.length; ni++) {
        const n = s.notes[ni]!;
        if (Math.hypot(p.x - n.x, p.y - n.y) <= HANDLE_R + 6) return { si, ni };
      }
    }
    return null;
  };

  const describe = (n: NotePt, preset: SoundPreset) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const h = canvas.clientHeight;
    const w = canvas.clientWidth;
    const idx = Math.round((1 - n.y / h) * (SCALE.length - 1));
    const semitone = SCALE[Math.max(0, Math.min(SCALE.length - 1, idx))] ?? 0;
    const dur = Math.min(2.2, 0.18 + (n.len / Math.max(w, 1)) * 3.2);
    setLast(`${NOTE_NAMES[(3 + semitone) % 12]} · ${dur.toFixed(2)} с · ${preset.name}`);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    ensureAudio();
    const p = pos(e);
    if (pickSlot !== null) {
      const c = ensureImgCache();
      if (c) {
        const i = (Math.max(0, Math.min(c.h - 1, Math.floor(p.y))) * c.w + Math.max(0, Math.min(c.w - 1, Math.floor(p.x)))) * 4;
        const hex = "#" + [c.data[i], c.data[i + 1], c.data[i + 2]].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("");
        setSlots((all) => all.map((x, j) => j === pickSlot ? { ...x, color: hex } : x));
      }
      setPickSlot(null);
      return;
    }
    if (mode === "edit") {
      const hit = findHandle(p);
      dragRef.current = hit;
      if (hit) {
        const s = strokesRef.current[hit.si]!;
        const preset = presetsRef.current.find(pr => pr.id === s.presetId);
        if (!preset) return;
        const n = s.notes[hit.ni]!;
        describe(n, preset);
        playNote(n, preset);
      }
      return;
    }
    currentRef.current = { pts: [p], presetId: currentPresetId, notes: [] };
    lastSoundPtRef.current = p;
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pos(e);
    if (mode === "edit") {
      const drag = dragRef.current;
      if (!drag) { hoverRef.current = findHandle(p); return; }
      const s = strokesRef.current[drag.si];
      const preset = presetsRef.current.find(pr => pr.id === s?.presetId);
      if (!s || !preset) return;
      const n = s.notes[drag.ni];
      if (!n) return;
      const anchor = s.pts[n.pi]!;
      const dx = p.x - anchor.x;
      const dy = p.y - anchor.y;
      const span = 6;
      for (let i = -span; i <= span; i++) {
        const pt = s.pts[n.pi + i];
        if (!pt) continue;
        const f = 1 - Math.abs(i) / (span + 1);
        pt.x += dx * f;
        pt.y += dy * f;
      }
      refreshNotes(s);
      describe(n, preset);
      return;
    }
    const cur = currentRef.current;
    if (!cur) return;
    cur.pts.push(p);
    const anchor = lastSoundPtRef.current;
    const preset = presetsRef.current.find(pr => pr.id === cur.presetId);
    if (!preset) return;
    if (anchor && Math.hypot(p.x - anchor.x, p.y - anchor.y) > NOTE_SPACING) {
      playNote({
        x: p.x, y: p.y,
        angle: (Math.atan2(-(p.y - anchor.y), p.x - anchor.x) * 180) / Math.PI,
        len: Math.hypot(p.x - anchor.x, p.y - anchor.y),
      }, preset);
      lastSoundPtRef.current = p;
    }
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode === "edit") {
      const drag = dragRef.current;
      if (drag) {
        const s = strokesRef.current[drag.si];
        const preset = presetsRef.current.find(pr => pr.id === s?.presetId);
        if (s && preset) {
          const n = s.notes[drag.ni];
          if (n) playNote(n, preset);
        }
      }
      dragRef.current = null;
      return;
    }
    const cur = currentRef.current;
    if (!cur) return;
    cur.pts.push(pos(e));
    if (cur.pts.length > 2) {
      cur.notes = buildNotes(cur.pts);
      strokesRef.current.push(cur);
      setStrokeCount(strokesRef.current.length);
    }
    currentRef.current = null;
    lastSoundPtRef.current = null;
  };

  const clear = () => {
    strokesRef.current = [];
    currentRef.current = null;
    flashRef.current.clear();
    dragRef.current = null;
    hoverRef.current = null;
    setStrokeCount(0);
    setLast(null);
  };

  const addPreset = () => {
    const newId = `preset-${Date.now()}`;
    const hue = Math.floor(Math.random() * 360);
    const newPreset: SoundPreset = {
      id: newId, name: `Цвет ${presets.length + 1}`, hue,
      oscType: "sine", pulseWidth: 0.5, filterFreq: 800, filterQ: 3,
      distortion: 0, bitcrusher: 0, delayTime: 0, delayFeedback: 0, volume: 0.28,
    };
    setPresets([...presets, newPreset]);
    setCurrentPresetId(newId);
  };

  const deletePreset = (id: string) => {
    if (presets.length <= 1) return;
    const newPresets = presets.filter(p => p.id !== id);
    setPresets(newPresets);
    if (currentPresetId === id) setCurrentPresetId(newPresets[0]?.id ?? "");
  };

  const updatePreset = (id: string, updates: Partial<SoundPreset>) => {
    setPresets(presets.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const updateSonSettings = (updates: Partial<SonificationSettings>) => {
    setSonSettings({ ...sonSettings, ...updates });
  };

  const handleImageLoad = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ensureAudio();
    const img = new Image();
    img.onload = () => {
      setBgImage(img);
      setImageSonification(true);
      setNotice("Изображение загружено. Sonification включен.");
    };
    img.onerror = () => {
      setNotice("Ошибка загрузки изображения");
    };
    img.src = URL.createObjectURL(file);
  };

  const removeImage = () => {
    setBgImage(null);
    setImageSonification(false);
    setNotice(null);
  };

  const pick = (candidates: string[]) => {
    for (const m of candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
    }
    return "";
  };

  const startVideo = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    ensureAudio();
    const recDest = recDestRef.current;
    if (!recDest) return;
    const mimeType = pick(["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"]);
    if (!mimeType) { setNotice("Браузер не умеет записывать видео с холста."); return; }
    const isMp4 = mimeType.startsWith("video/mp4");
    setNotice(isMp4 ? null : "Браузер не поддерживает MP4 — видео сохранится в формате WEBM.");
    const stream = canvas.captureStream(60);
    for (const t of recDest.stream.getAudioTracks()) stream.addTrack(t);
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (ev) => ev.data.size > 0 && chunks.push(ev.data);
    rec.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
      setVideoFile((prev) => { if (prev) URL.revokeObjectURL(prev.url); return { url, name: isMp4 ? "liniofon.mp4" : "liniofon.webm" }; });
      setRecVideo(false);
    };
    videoRecRef.current = rec;
    rec.start(200);
    setRecVideo(true);
  };

  const startAudio = () => {
    ensureAudio();
    const recDest = recDestRef.current;
    if (!recDest) return;
    const mimeType = pick(["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]);
    if (!mimeType) { setNotice("Браузер не умеет записывать звук."); return; }
    const ext = mimeType.startsWith("audio/mp4") ? "m4a" : mimeType.startsWith("audio/ogg") ? "ogg" : "webm";
    const rec = new MediaRecorder(recDest.stream, { mimeType });
    const chunks: Blob[] = [];
    rec.ondataavailable = (ev) => ev.data.size > 0 && chunks.push(ev.data);
    rec.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
      setAudioFile((prev) => { if (prev) URL.revokeObjectURL(prev.url); return { url, name: `liniofon.${ext}` }; });
      setRecAudio(false);
    };
    audioRecRef.current = rec;
    rec.start(200);
    setRecAudio(true);
  };

  const stopVideo = () => { videoRecRef.current?.stop(); videoRecRef.current = null; };
  const stopAudio = () => { audioRecRef.current?.stop(); audioRecRef.current = null; };

  const btn = "rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-card-foreground transition-colors hover:bg-accent";
  const btnPrimary = "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90";
  const btnStop = "inline-flex items-center gap-2 rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground transition-opacity hover:opacity-90";

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 px-4 py-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Линиофон</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Рисуйте свободные линии — они остаются на холсте и звучат по кругу.
              Каждый цвет имеет свой звук.
            </p>
          </div>
          <div className="text-right text-sm text-muted-foreground">
            <div>Линий: {strokeCount}</div>
            <div className="font-mono">{last ?? "—"}</div>
          </div>
        </header>

        {/* ПАНЕЛЬ ЦВЕТОВ И ПРЕСЕТОВ */}
        <div className="rounded-xl border border-border bg-card p-4 shadow-lg">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Цвет линии</span>
              <div className="flex flex-wrap gap-1">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setCurrentPresetId(p.id)}
                    className={`h-8 w-8 rounded border-2 transition-all ${
                      currentPresetId === p.id ? "border-white scale-110 shadow-lg" : "border-transparent hover:border-white/50"
                    }`}
                    style={{ backgroundColor: `oklch(0.7 0.2 ${p.hue})` }}
                    title={p.name}
                  />
                ))}
                <button
                  onClick={addPreset}
                  className="h-8 w-8 rounded border-2 border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary"
                  title="Добавить цвет"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Пресет звука</span>
              <select
                value={currentPresetId}
                onChange={(e) => setCurrentPresetId(e.target.value)}
                className="rounded border border-border bg-background px-3 py-1.5 text-sm"
              >
                {presets.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Управление</span>
              <div className="flex gap-1">
                <button onClick={() => setShowSettings(!showSettings)} className={btn}>
                  {showSettings ? "Скрыть" : "Настроить звук"}
                </button>
                {presets.length > 1 && (
                  <button
                    onClick={() => deletePreset(currentPresetId)}
                    className="rounded-md border border-destructive bg-background px-3 py-2 text-sm text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  >
                    Удалить
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Текущий</span>
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded" style={{ backgroundColor: `oklch(0.7 0.2 ${currentPreset.hue})` }} />
                <span className="text-sm font-medium">{currentPreset.name}</span>
              </div>
            </div>
          </div>

          {showSettings && (
            <div className="mt-4 border-t border-border pt-4">
              <h3 className="mb-3 text-sm font-semibold">Настройки: {currentPreset.name}</h3>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Название</label>
                  <input type="text" value={currentPreset.name} onChange={(e) => updatePreset(currentPreset.id, { name: e.target.value })} className="rounded border border-border bg-background px-2 py-1 text-sm" />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Цвет: {currentPreset.hue}°</label>
                  <input type="range" min={0} max={360} step={1} value={currentPreset.hue} onChange={(e) => updatePreset(currentPreset.id, { hue: Number(e.target.value) })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Тембр</label>
                  <select value={currentPreset.oscType} onChange={(e) => updatePreset(currentPreset.id, { oscType: e.target.value as OscType })} className="rounded border border-border bg-background px-2 py-1 text-sm">
                    <option value="sine">Синус (мягкий)</option>
                    <option value="triangle">Треугольник (флейта)</option>
                    <option value="sawtooth">Пила (SEGA)</option>
                    <option value="square">Квадрат (NES)</option>
                    <option value="pulse">Pulse (чиптюн)</option>
                    <option value="noise">Шум (8-bit)</option>
                  </select>
                </div>
                {currentPreset.oscType === "pulse" && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-muted-foreground">Ширина Pulse: {currentPreset.pulseWidth.toFixed(2)}</label>
                    <input type="range" min={0.1} max={0.9} step={0.05} value={currentPreset.pulseWidth} onChange={(e) => updatePreset(currentPreset.id, { pulseWidth: Number(e.target.value) })} />
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Фильтр: {currentPreset.filterFreq} Hz</label>
                  <input type="range" min={100} max={8000} step={50} value={currentPreset.filterFreq} onChange={(e) => updatePreset(currentPreset.id, { filterFreq: Number(e.target.value) })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Резонанс: {currentPreset.filterQ}</label>
                  <input type="range" min={0.1} max={20} step={0.1} value={currentPreset.filterQ} onChange={(e) => updatePreset(currentPreset.id, { filterQ: Number(e.target.value) })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Дисторшн: {currentPreset.distortion}</label>
                  <input type="range" min={0} max={30} step={1} value={currentPreset.distortion} onChange={(e) => updatePreset(currentPreset.id, { distortion: Number(e.target.value) })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Bitcrusher: {currentPreset.bitcrusher} бит</label>
                  <input type="range" min={0} max={16} step={1} value={currentPreset.bitcrusher} onChange={(e) => updatePreset(currentPreset.id, { bitcrusher: Number(e.target.value) })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Эхо: {(currentPreset.delayTime * 1000).toFixed(0)} мс</label>
                  <input type="range" min={0} max={1000} step={10} value={currentPreset.delayTime * 1000} onChange={(e) => updatePreset(currentPreset.id, { delayTime: Number(e.target.value) / 1000 })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Обратная связь: {Math.round(currentPreset.delayFeedback * 100)}%</label>
                  <input type="range" min={0} max={90} step={5} value={currentPreset.delayFeedback * 100} onChange={(e) => updatePreset(currentPreset.id, { delayFeedback: Number(e.target.value) / 100 })} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Громкость: {Math.round(currentPreset.volume * 100)}%</label>
                  <input type="range" min={0} max={100} step={1} value={currentPreset.volume * 100} onChange={(e) => updatePreset(currentPreset.id, { volume: Number(e.target.value) / 100 })} />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ПАНЕЛЬ SONIFICATION (появляется только при загруженном изображении) */}
        {bgImage && (
          <div className="rounded-xl border border-primary/50 bg-card p-4 shadow-lg">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Цвета изображения → звук</span>
                <span className="text-xs text-muted-foreground">Каналы: цвет → свой синтезатор (Настройки)</span>
                <div className="flex gap-1">
                  <button
                    onClick={() => { ensureAudio(); setImageSonification(!imageSonification); }}
                    className={imageSonification ? btnPrimary : btn}
                  >
                    {imageSonification ? "🔊 ВКЛ" : "🔇 ВЫКЛ"}
                  </button>
                  <button onClick={() => setShowSonSettings(!showSonSettings)} className={btn}>
                    {showSonSettings ? "Скрыть" : "Настройки"}
                  </button>
                  <button onClick={removeImage} className="rounded-md border border-destructive bg-background px-3 py-2 text-sm text-destructive hover:bg-destructive hover:text-destructive-foreground">
                    Убрать
                  </button>
                </div>
              </div>
            </div>

            {showSonSettings && (
              <div className="mt-4 border-t border-border pt-4 space-y-3">
                <div className="flex flex-wrap items-end gap-4">
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">Голоса: {sonSettings.bands}
                    <input type="range" min={10} max={50} step={5} value={sonSettings.bands} onChange={(e) => updateSonSettings({ bands: Number(e.target.value) })} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">Базовая октава: C{sonSettings.baseOctave}
                    <input type="range" min={1} max={5} step={1} value={sonSettings.baseOctave} onChange={(e) => updateSonSettings({ baseOctave: Number(e.target.value) })} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">Общая громкость: {Math.round(sonSettings.volume * 100)}%
                    <input type="range" min={0} max={30} step={1} value={sonSettings.volume * 100} onChange={(e) => updateSonSettings({ volume: Number(e.target.value) / 100 })} />
                  </label>
                  <button onClick={() => setSlots((s) => s.length >= 6 ? s : [...s, { ...DEFAULT_SLOTS[0]!, id: Date.now(), color: "#ffffff" }])} className={btn}>+ Канал</button>
                </div>
                {slots.map((s, i) => {
                  const up = (u: Partial<ColorSlot>) => setSlots((all) => all.map((x, j) => j === i ? { ...x, ...u } : x));
                  const tg = <K extends keyof ColorSlot>(k: K, opts: { v: ColorSlot[K]; l: string }[]) => (
                    <div className="inline-flex overflow-hidden rounded border border-border">
                      {opts.map((o) => (
                        <button key={String(o.v)} onClick={() => up({ [k]: o.v } as Partial<ColorSlot>)} className={`px-2 py-1 text-xs ${s[k] === o.v ? "bg-primary text-primary-foreground" : "bg-background"}`}>{o.l}</button>
                      ))}
                    </div>
                  );
                  const sl = (k: "tolerance" | "threshold" | "detune" | "glide" | "cutoff" | "resonance" | "attack" | "pan" | "volume", label: string, min: number, max: number, step: number) => (
                    <label className="flex flex-col text-[11px] text-muted-foreground">{label}: {s[k]}
                      <input type="range" min={min} max={max} step={step} value={s[k]} onChange={(e) => up({ [k]: Number(e.target.value) })} className="w-24" />
                    </label>
                  );
                  return (
                    <div key={s.id} className={`rounded-lg border p-2 ${s.on ? "border-border" : "border-border opacity-50"}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <button onClick={() => up({ on: !s.on })} className={`px-2 py-1 text-xs rounded border ${s.on ? "bg-primary text-primary-foreground" : "bg-background"}`}>{s.on ? "ON" : "OFF"}</button>
                        <input type="color" value={s.color} onChange={(e) => up({ color: e.target.value })} className="h-7 w-10" />
                        <button onClick={() => setPickSlot(pickSlot === i ? null : i)} className={`px-2 py-1 text-xs rounded border ${pickSlot === i ? "bg-primary text-primary-foreground" : "bg-background"}`}>{pickSlot === i ? "Кликни по картинке" : "Пипетка"}</button>
                        {tg("wave", [{ v: "pulse12", l: "P12" }, { v: "pulse25", l: "P25" }, { v: "square", l: "SQR" }, { v: "triangle", l: "TRI" }, { v: "saw", l: "SAW" }, { v: "noise", l: "NOISE" }])}
                        {tg("octave", [{ v: -2, l: "-2" }, { v: -1, l: "-1" }, { v: 0, l: "0" }, { v: 1, l: "+1" }, { v: 2, l: "+2" }])}
                        {tg("filterType", [{ v: "lowpass", l: "LP" }, { v: "bandpass", l: "BP" }, { v: "highpass", l: "HP" }])}
                        {tg("arp", [{ v: "off", l: "ARP off" }, { v: "up", l: "↑" }, { v: "down", l: "↓" }, { v: "random", l: "?" }])}
                        <button onClick={() => setSlots((all) => all.filter((_, j) => j !== i))} className="ml-auto px-2 py-1 text-xs text-destructive">✕</button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-3">
                        {sl("tolerance", "Допуск", 1, 100, 1)}
                        {sl("threshold", "Порог", 0, 200, 5)}
                        {sl("detune", "Detune ¢", -50, 50, 1)}
                        {sl("glide", "Glide мс", 0, 300, 5)}
                        {sl("cutoff", "Cutoff Hz", 100, 16000, 100)}
                        {sl("resonance", "Res", 0.1, 20, 0.1)}
                        {sl("attack", "Атака мс", 0, 200, 1)}
                        {sl("pan", "Pan", -1, 1, 0.1)}
                        {sl("volume", "Громк.", 0, 2, 0.05)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ПАНЕЛЬ УПРАВЛЕНИЯ */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-border">
            <button onClick={() => setMode("draw")} className={`px-4 py-2 text-sm font-medium transition-colors ${mode === "draw" ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground hover:bg-accent"}`}>Рисование</button>
            <button onClick={() => setMode("edit")} className={`px-4 py-2 text-sm font-medium transition-colors ${mode === "edit" ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground hover:bg-accent"}`}>Настройка звука</button>
          </div>
          <button onClick={() => { ensureAudio(); setPlaying((p) => !p); }} className={btnPrimary}>{playing ? "Пауза" : "Играть"}</button>
          <label className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
            <span className="text-muted-foreground">Круг</span>
            <input type="range" min={2} max={16} step={1} value={loopSec} onChange={(e) => setLoopSec(Number(e.target.value))} />
            <span className="w-8 font-mono">{loopSec}с</span>
          </label>
          <label className={btn}>
            📷 Загрузить изображение
            <input type="file" accept="image/*" className="hidden" onChange={handleImageLoad} />
          </label>
          <button onClick={recVideo ? stopVideo : startVideo} className={recVideo ? btnStop : btn}>
            {recVideo ? (<><span className="size-2 animate-pulse rounded-full bg-current" />Стоп видео</>) : ("Записать видео")}
          </button>
          <button onClick={recAudio ? stopAudio : startAudio} className={recAudio ? btnStop : btn}>
            {recAudio ? (<><span className="size-2 animate-pulse rounded-full bg-current" />Стоп аудио</>) : ("Записать аудио")}
          </button>
          <button onClick={clear} className={btn}>Очистить холст</button>
          {videoFile && !recVideo && (<a href={videoFile.url} download={videoFile.name} className={btn}>Скачать {videoFile.name}</a>)}
          {audioFile && !recAudio && (<a href={audioFile.url} download={audioFile.name} className={btn}>Скачать {audioFile.name}</a>)}
        </div>

        {notice && <p className="text-xs text-muted-foreground">{notice}</p>}

        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={`h-[62vh] w-full touch-none rounded-xl border border-border shadow-lg ${mode === "edit" ? "cursor-grab" : "cursor-crosshair"}`}
          aria-label="Холст для рисования звучащих линий"
        />

        <footer className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span>Каждый цвет = свой звук</span>
          <span>Пиксельные линии</span>
          <span>Тембры: синус, треугольник, пила, квадрат, pulse, шум</span>
          {bgImage && <span>🎨 Изображение загружено</span>}
        </footer>
      </div>
    </main>
  );
}
