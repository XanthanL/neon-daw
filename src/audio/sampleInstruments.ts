/**
 * 采样乐器常量（纯字符串，不依赖 Tone.js）
 * 单独成文件，让首屏的 projectStore / 生成器可以安全引用而不把 Tone 拉进首屏包。
 */

/** 常用采样乐器（与 public/samples 下的文件夹名一致） */
export const SAMPLE_INSTRUMENTS = {
  piano: 'piano',
  ePiano: 'electric_piano_1',
  bass: 'acoustic_bass',
  strings: 'synth_strings_1',
} as const;

/** 署名（README / 页脚展示，满足 CC-BY） */
export const SAMPLE_ATTRIBUTION =
  'Piano: Salamander Grand Piano v3 by Alexander Holm (CC-BY 3.0) · Other instruments: FluidR3_GM (CC-BY 3.0)';
