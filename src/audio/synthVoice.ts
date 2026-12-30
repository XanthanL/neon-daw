/**
 * 合成器 voice 配置推导（纯函数，无运行时 Tone 依赖）
 * - 双振荡器：每个振荡器是一条独立的 MonoSynth 声部（自带滤波 + 滤波包络 + ADSR），
 *   电平在引擎侧用独立 Gain 混合；osc2 的 detune 走 voice 的 detune（cents），
 *   不再被误当半音加到音高上。
 * - 声源路由：sampler（只采样）/ synth（只合成器）/ hybrid（叠加）。
 *   缺省规则：通道有 sampleInstrument → hybrid，否则 synth。
 */
import type * as Tone from 'tone';
import type { Channel, SourceMode, SynthParams } from '../types/project';

/** 深层 Partial（Tone 语音选项的嵌套结构需要；数组保持原样） */
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends Array<infer U>
    ? Array<U>
    : T[P] extends object
      ? DeepPartial<T[P]>
      : T[P];
};

/** hybrid 模式下合成层的衰减：采样为主，合成器作音色叠加，避免叠加过载 */
export const HYBRID_SYNTH_TRIM = 0.6;

/** 单个振荡器的 MonoSynth 选项（滤波 + 滤波包络 + ADSR 两层共用同一组参数） */
export function oscToOptions(
  p: SynthParams | undefined,
  slot: 1 | 2,
): DeepPartial<Tone.MonoSynthOptions> {
  if (!p) return {};
  const oscillatorType = slot === 1 ? p.osc1Waveform : p.osc2Waveform;
  return {
    oscillator: { type: oscillatorType },
    detune: slot === 2 ? p.osc2Detune : 0,
    envelope: {
      attack: p.attack,
      decay: p.decay,
      sustain: p.sustain,
      release: p.release,
    },
    filter: { type: p.filterType, Q: p.filterQ },
    filterEnvelope: {
      baseFrequency: Math.max(20, p.filterCutoff),
      attack: Math.min(p.attack, 0.03),
      decay: Math.max(p.decay, 0.05),
      sustain: p.sustain,
      release: p.release,
      // 滤波包络量 0-1 → 0-4 个八度的扫频深度
      octaves: p.filterEnvAmount * 4,
    },
  };
}

/** 振荡器八度 → 相对根音的半音偏移 */
export function oscSemitones(p: SynthParams | undefined, slot: 1 | 2): number {
  return (slot === 1 ? (p?.osc1Octave ?? 0) : (p?.osc2Octave ?? 0)) * 12;
}

/** 振荡器电平 0..1 */
export function oscLevel(p: SynthParams | undefined, slot: 1 | 2): number {
  const v = slot === 1 ? (p?.osc1Level ?? 0.8) : (p?.osc2Level ?? 0.35);
  return Math.min(1, Math.max(0, v));
}

export interface SourceRouting {
  mode: SourceMode;
  useSample: boolean;
  useSynth: boolean;
}

/** 解析通道的声源路由（无采样通道永远走合成器，不会静音） */
export function resolveSourceMode(
  ch: Pick<Channel, 'sourceMode' | 'sampleInstrument'>,
): SourceRouting {
  const hasSample = Boolean(ch.sampleInstrument);
  const mode: SourceMode = ch.sourceMode ?? (hasSample ? 'hybrid' : 'synth');
  if (!hasSample) return { mode, useSample: false, useSynth: true };
  return { mode, useSample: mode !== 'synth', useSynth: mode !== 'sampler' };
}
