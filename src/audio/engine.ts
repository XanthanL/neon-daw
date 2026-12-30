/**
 * NeonDAW · Tone.js 音频引擎核心
 *
 * 信号链：
 *   Channel 音源（鼓合成器 / 双振荡器合成器 / 本地采样）
 *     → 通道 Gain（通道音量）→ 通道 Panner
 *     → 混音轨 input → FX 链（FxInstance 实时构建，旁路的跳过）→ 轨道 Fader → 轨道 Pan
 *     → 静音/独奏门（Gain 0/1）→ Master input
 *     → Master FX 链（Limiter 等）→ Master Fader → 安全 Limiter
 *     → Destination，并分接 Meter（电平表）+ Analyser（频谱）
 *
 * 合成器（kind === 'synth'）：
 *   osc1 / osc2 各是一条独立的 MonoSynth 声部（波形/八度/失谐/电平 + 共用滤波与 ADSR），
 *   各自经 oscXGain 汇入通道 gain；采样乐器（sampleInstrument）按 sourceMode
 *   （sampler / synth / hybrid）决定是否与合成层同时发声。
 *
 * 走带：Tone.Transport + 16 分音符步进调度器（scheduleRepeat + lookahead），
 * 播放位置回调经 Tone.Draw 精准派发 uiStore.currentStep 驱动 UI 播放头。
 *
 * 性能约定：
 *   - store 订阅按域比较引用（channels / patterns / mixerTracks / bpm），只同步变化的部分；
 *   - 采样预载只在「采样通道集合」或「pattern.notes 引用」真正变化时重扫；
 *   - 电平表走单条 RAF 循环 + ~30fps 节流，无订阅者时自动停（不再每组件各开一条 RAF）。
 */
import * as Tone from 'tone';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import type { Channel, FxInstance, Note, Pattern, Project } from '../types/project';
import { applyFxParams, createFx } from './effects';
import { createDrumVoice, type DrumVoice } from './drumSynths';
import { SampleVoice } from './samples';
import {
  HYBRID_SYNTH_TRIM,
  oscLevel,
  oscSemitones,
  oscToOptions,
  resolveSourceMode,
} from './synthVoice';

const MASTER_ID = 'track-master';

/** 电平推送的最小间隔（~30fps） */
const LEVEL_INTERVAL_MS = 33;

/** 电平快照：key 为 trackId（master 用 'master'） */
export type LevelSnapshot = Record<string, number>;
type LevelListener = (levels: LevelSnapshot) => void;

interface ChannelNodes {
  gain: Tone.Gain;
  panner: Tone.Panner;
  drum: DrumVoice | null;
  /** 双振荡器：各一条 MonoSynth 声部，经 oscXGain 汇入通道 gain */
  poly1: Tone.PolySynth<Tone.MonoSynth> | null;
  poly2: Tone.PolySynth<Tone.MonoSynth> | null;
  osc1Gain: Tone.Gain | null;
  osc2Gain: Tone.Gain | null;
  /** 本地采样声部（sourceMode 决定是否发声，未加载的键回退合成器） */
  sample: SampleVoice | null;
  /** 通道结构签名（kind/drumType/路由/鼓调音/采样乐器变化时重建该通道音源） */
  sig: string;
  /** 上次应用的合成器参数 + 声源路由签名（避免每次 store 变化都 set） */
  paramSig: string;
  /** 最近一次同步的通道对象：触发时读 sourceMode / synthParams，免回 store 查 */
  channel: Channel;
}

interface TrackNodes {
  input: Tone.Gain;
  fader: Tone.Gain;
  panner: Tone.Panner;
  gate: Tone.Gain;
  /** 当前静音门状态（只在变化时 rampTo） */
  gateOn: boolean;
  fxById: Map<string, Tone.ToneAudioNode>;
  fxSig: string;
  /** 轨道电平表（Master 为 null，使用链尾全局 Meter） */
  meter: Tone.Meter | null;
}

interface LoopContext {
  loopOn: boolean;
  /** 循环区间总步数（不循环时即单次播放的总步数） */
  steps: number;
}

/** Song 编曲末端小节数 */
const songEndBars = (proj: Project): number => {
  let end = 0;
  for (const t of proj.song.tracks) {
    for (const c of t.clips) {
      const bars = proj.patterns.find((p) => p.id === c.patternId)?.bars ?? 1;
      end = Math.max(end, c.startBar + bars);
    }
  }
  return Math.max(1, end);
};

export class AudioEngine {
  private inited = false;
  private channels = new Map<string, ChannelNodes>();
  private tracks = new Map<string, TrackNodes>();
  private masterLimiter: Tone.Limiter | null = null;
  private meter: Tone.Meter | null = null;
  private analyser: Tone.Analyser | null = null;
  private metroSynth: Tone.Synth | null = null;
  private stepRepeatId: number | null = null;
  private step = 0;
  private loopCtx: LoopContext = { loopOn: true, steps: 16 };
  private loopSig = '';
  private unsubs: Array<() => void> = [];
  /** 按住的音符（channelId → midi → 双振荡器频率，用于精准 release） */
  private heldFreqs = new Map<string, Map<number, { f1: number; f2: number }>>();
  /**
   * noteOn 是异步的（先 await unlock 起音频），快速点按/页面首次交互时
   * noteOff 会先于 attack 落地 → 松手找不到可释放的音，attack 卡成永动低频嗡嗡声。
   * inflight 记录「noteOn 已发但还没落地」的键；pendingOff 记录其间到达的松手，落地时作废该次发声。
   */
  private noteOnInflight = new Map<string, Set<number>>();
  private noteOffWaiting = new Map<string, Set<number>>();
  /** 采样预载缓存：各 pattern 的 notes 引用 + 采样通道集合签名（只在真变化时重扫） */
  private notesRefs = new Map<string, Note[]>();
  private sampleKey = '';
  /** 电平订阅：单 RAF 循环 + 节流，无订阅者时自动停 */
  private levelSubs = new Map<number, { ids: string[]; cb: LevelListener }>();
  private levelRaf = 0;
  private levelLast = -1e9;
  private levelSeq = 0;

  /* ============================================================
   * 生命周期
   * ============================================================ */

  /** 首次用户交互解锁音频上下文（浏览器自动播放策略） */
  async unlock(): Promise<void> {
    if (Tone.getContext().state !== 'running') await Tone.start();
  }

  /** 初始化引擎（幂等，首次交互 / 空闲预取时调用；StrictMode 双挂载安全） */
  init(): void {
    if (this.inited) return;
    this.inited = true;

    // 节拍器（监听用途，直连输出，不进混音链）
    this.metroSynth = new Tone.Synth({
      oscillator: { type: 'square' },
      envelope: { attack: 0.001, decay: 0.045, sustain: 0 },
      volume: -12,
    }).connect(Tone.getDestination());

    const proj = useProjectStore.getState();
    this.rebuildChannels(proj);

    // Master 链尾：master gate → 安全 Limiter → Destination（+ Meter/Analyser 分接）
    const master = this.tracks.get(MASTER_ID);
    if (master) {
      this.masterLimiter = new Tone.Limiter(-1);
      this.meter = new Tone.Meter({ smoothing: 0.75 });
      this.analyser = new Tone.Analyser('fft', 64);
      master.gate.connect(this.masterLimiter);
      this.masterLimiter.connect(Tone.getDestination());
      this.masterLimiter.connect(this.meter);
      this.masterLimiter.connect(this.analyser);
    }

    this.applyMix(proj, null);
    this.syncSampledNotes(proj);
    this.applyLoop(true);

    // 16 分音符步进调度器（lookahead 由 Transport 内部保证）
    this.stepRepeatId = Tone.getTransport().scheduleRepeat(
      (time) => this.onStep(time),
      '16n',
    );

    // 订阅 store：按域比较引用，只同步真正变化的链路部分
    this.unsubs.push(
      useProjectStore.subscribe((s, prev) => {
        const channelsChanged = s.channels !== prev.channels;
        const patternsChanged = s.patterns !== prev.patterns;
        const mixerChanged = s.mixerTracks !== prev.mixerTracks || s.bpm !== prev.bpm;
        if (channelsChanged) this.rebuildChannels(s);
        if (mixerChanged) this.applyMix(s, prev);
        if (
          channelsChanged ||
          patternsChanged ||
          s.currentPatternId !== prev.currentPatternId ||
          s.song !== prev.song
        ) {
          this.applyLoop();
        }
        if (channelsChanged || patternsChanged) this.syncSampledNotes(s);
      }),
    );
    this.unsubs.push(
      useUiStore.subscribe((s, prev) => {
        if (
          s.loopOn !== prev.loopOn ||
          s.playMode !== prev.playMode ||
          s.loopBars !== prev.loopBars
        ) {
          this.applyLoop();
        }
      }),
    );
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs = [];
    const transport = Tone.getTransport();
    if (this.stepRepeatId !== null) transport.clear(this.stepRepeatId);
    this.stepRepeatId = null;
    transport.stop();
    for (const nodes of this.channels.values()) this.disposeChannel(nodes);
    this.channels.clear();
    for (const t of this.tracks.values()) {
      for (const n of t.fxById.values()) n.dispose();
      t.input.dispose();
      t.fader.dispose();
      t.panner.dispose();
      t.gate.dispose();
      t.meter?.dispose();
    }
    this.tracks.clear();
    this.heldFreqs.clear();
    this.notesRefs.clear();
    this.sampleKey = '';
    if (this.levelRaf) {
      cancelAnimationFrame(this.levelRaf);
      this.levelRaf = 0;
    }
    this.levelSubs.clear();
    this.metroSynth?.dispose();
    this.metroSynth = null;
    this.masterLimiter?.dispose();
    this.masterLimiter = null;
    this.meter?.dispose();
    this.meter = null;
    this.analyser?.dispose();
    this.analyser = null;
    this.inited = false;
  }

  /* ============================================================
   * 走带（Transport 封装）
   * ============================================================ */

  /**
   * 从当前播放头位置起播（支持停止后先拖动进度再播放）。
   * @returns 是否真正启动；浏览器拒绝恢复 AudioContext 时返回 false（不抛出，
   *   否则 `void engine.togglePlay()` 的调用点会变成未处理的 promise rejection）
   */
  async play(): Promise<boolean> {
    try {
      await this.unlock();
    } catch {
      return false;
    }
    const transport = Tone.getTransport();
    this.applyLoop(true);
    const ticksPerStep = transport.PPQ / 4;
    this.step =
      Math.max(0, Math.floor(transport.ticks / ticksPerStep)) % (this.loopCtx.steps || 16);
    transport.start('+0.05'); // 留一点 lookahead 余量保证首步精准
    useUiStore.getState().setIsPlaying(true);
    return true;
  }

  stop(): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.seconds = 0; // 位置归零
    Tone.getDraw().cancel();
    this.step = 0;
    this.releaseAllHeld(); // 兜底：停播时不收的延音会一直嗡嗡
    const ui = useUiStore.getState();
    ui.setIsPlaying(false);
    ui.setCurrentStep(0);
  }

  /** 强制释放所有在途/按住的音（防卡音），并清空竞态簿记 */
  private releaseAllHeld(): void {
    for (const [channelId, held] of this.heldFreqs) {
      const nodes = this.channels.get(channelId);
      for (const { f1, f2 } of held.values()) {
        nodes?.poly1?.triggerRelease(f1);
        nodes?.poly2?.triggerRelease(f2);
      }
      held.clear();
    }
    for (const nodes of this.channels.values()) nodes.sample?.releaseAll();
    for (const waiting of this.noteOffWaiting.values()) waiting.clear();
    for (const inflight of this.noteOnInflight.values()) inflight.clear();
  }

  /** 跳转播放头到某个 16 分步（0 基，按循环区间夹取）；播放中即时生效 */
  seekStep(step: number): void {
    const transport = Tone.getTransport();
    const region = this.loopCtx.steps || 16;
    const clamped = Math.max(0, Math.min(region - 1, Math.floor(step)));
    const secPerStep = 60 / transport.bpm.value / 4;
    transport.seconds = clamped * secPerStep;
    this.step = clamped;
    useUiStore.getState().setCurrentStep(clamped);
  }

  async togglePlay(): Promise<void> {
    if (Tone.getTransport().state === 'started') this.stop();
    else await this.play();
  }

  /* ============================================================
   * 步进调度
   * ============================================================ */

  private onStep(time: number): void {
    const ui = useUiStore.getState();
    const proj = useProjectStore.getState();
    const step = this.step;

    // UI 播放头：Tone.Draw 在精准时刻派发当前 step 索引
    Tone.getDraw().schedule(() => {
      useUiStore.getState().setCurrentStep(step);
    }, time);

    // 节拍器：每拍一击，小节首拍高音
    if (ui.metronomeOn && this.metroSynth && step % 4 === 0) {
      const down = step % 16 === 0;
      this.metroSynth.triggerAttackRelease(
        down ? 1760 : 1175,
        0.02,
        time,
        down ? 0.9 : 0.5,
      );
    }

    // 内容调度（lookahead：此刻读取的是即将发声的步，编辑即时生效）
    if (ui.playMode === 'pattern') {
      const pat = proj.patterns.find((p) => p.id === proj.currentPatternId);
      if (pat) this.schedulePatternStep(proj, pat, step % (pat.bars * 16), time);
    } else {
      this.scheduleSongStep(proj, step, time);
    }

    // 步进推进：循环模式跟随 Transport 回绕；不循环则播完一次自动停止回起点
    const total = this.loopCtx.steps;
    const next = step + 1;
    if (ui.loopOn) {
      this.step = next >= total ? 0 : next;
    } else if (next >= total) {
      const stopTime = time + Tone.Time('16n').toSeconds();
      Tone.getTransport().stop(stopTime);
      Tone.getDraw().schedule(() => {
        this.step = 0;
        const u = useUiStore.getState();
        u.setIsPlaying(false);
        u.setCurrentStep(0);
      }, stopTime);
      this.step = 0;
    } else {
      this.step = next;
    }
  }

  private schedulePatternStep(
    proj: Project,
    pat: Pattern,
    patternStep: number,
    time: number,
  ): void {
    for (const ch of proj.channels) {
      const sd = pat.steps[ch.id]?.[patternStep];
      if (sd?.on) this.triggerChannel(ch, sd.velocity, time);
    }
    for (const n of pat.notes) {
      if (n.startStep === patternStep) {
        this.triggerSynthNote(n.channelId, n.pitch, n.velocity, time, n.lengthSteps);
      }
    }
  }

  private scheduleSongStep(proj: Project, step: number, time: number): void {
    const patById = new Map(proj.patterns.map((p) => [p.id, p]));
    for (const track of proj.song.tracks) {
      for (const clip of track.clips) {
        const pat = patById.get(clip.patternId);
        if (!pat) continue;
        const local = step - clip.startBar * 16;
        if (local < 0 || local >= pat.bars * 16) continue;
        this.schedulePatternStep(proj, pat, local, time);
      }
    }
  }

  /* ============================================================
   * 触发
   * ============================================================ */

  private triggerChannel(ch: Channel, velocity: number, time: number): void {
    const nodes = this.channels.get(ch.id);
    if (!nodes) return;
    if (nodes.drum) {
      nodes.drum.trigger(velocity, time);
      return;
    }
    if (nodes.poly1) this.triggerSynthNote(ch.id, 60, velocity, time, 1);
  }

  /** 两个振荡器在给定根音上的实际频率（八度由各振荡器独立决定） */
  private oscFreqs(p: Channel['synthParams'], midi: number): { f1: number; f2: number } {
    return {
      f1: Tone.Frequency(midi + oscSemitones(p, 1), 'midi').toFrequency(),
      f2: Tone.Frequency(midi + oscSemitones(p, 2), 'midi').toFrequency(),
    };
  }

  private triggerSynthNote(
    channelId: string,
    midi: number,
    velocity: number,
    time: number,
    lengthSteps = 1,
  ): void {
    const nodes = this.channels.get(channelId);
    if (!nodes) return;
    const ch = nodes.channel;
    const route = resolveSourceMode(ch);
    const dur = Tone.Time('16n').toSeconds() * Math.max(1, lengthSteps);
    const vel = Math.min(1, Math.max(0.01, velocity / 127));
    const p = ch.synthParams;

    // 采样声部：sourceMode 允许且键已加载才发声；未加载则后台补载并回退合成器
    let sampleOk = false;
    if (nodes.sample && route.useSample) {
      if (nodes.sample.trigger(midi, dur, time, vel)) sampleOk = true;
      else void nodes.sample.prepare([midi]);
    }
    // 纯采样模式采样成功 → 不让合成器叠上来；其余情况走双振荡器（含未加载回退）
    if (!route.useSynth && sampleOk) return;
    if (!nodes.poly1 || !nodes.poly2) return;

    const { f1, f2 } = this.oscFreqs(p, midi);
    nodes.poly1.triggerAttackRelease(f1, dur, time, vel);
    if ((p?.osc2Level ?? 0) > 0.001) {
      nodes.poly2.triggerAttackRelease(f2, dur, time, vel);
    }
  }

  /** 点击通道/键盘试听（自动解锁音频上下文） */
  async previewChannel(channelId: string, velocity = 100): Promise<void> {
    await this.unlock();
    const nodes = this.channels.get(channelId);
    if (!nodes) return;
    if (nodes.drum) this.triggerChannel(nodes.channel, velocity, Tone.now() + 0.02);
    else this.triggerSynthNote(channelId, 60, velocity, Tone.now() + 0.02, 1);
  }

  /**
   * 播放中的实时走带位置（供循环录音量化）：
   * stepFloat = 自循环起点起的 16 分步浮点索引；未播放返回 null。
   * 因 lookahead 调度，听到的内容约领先 1 个音频块，就近量化到 16 分格已足够准。
   */
  getLivePosition(): { stepFloat: number; stepSeconds: number } | null {
    const transport = Tone.getTransport();
    if (transport.state !== 'started') return null;
    const ticksPerStep = transport.PPQ / 4;
    return {
      stepFloat: transport.ticks / ticksPerStep,
      /* 逐帧轮询，不能每次 new Tone.Time：按 BPM 直接算 16 分时长 */
      stepSeconds: 60 / transport.bpm.value / 4,
    };
  }

  async previewNote(channelId: string, midi: number, velocity = 100): Promise<void> {
    await this.unlock();
    this.triggerSynthNote(channelId, midi, velocity, Tone.now() + 0.02, 1);
  }

  /** 预设试听：以指定音符序列短句预览某通道（音色取当前 store 参数） */
  async previewPhrase(
    channelId: string,
    midis: number[],
    gapSeconds = 0.22,
    lengthSteps = 2,
  ): Promise<void> {
    await this.unlock();
    const t0 = Tone.now() + 0.03;
    midis.forEach((m, i) => {
      this.triggerSynthNote(channelId, m, 100, t0 + i * gapSeconds, lengthSteps);
    });
  }

  /** 虚拟键盘按下（持续发声直到 noteOff） */
  async noteOn(channelId: string, midi: number, velocity = 100): Promise<void> {
    let inflight = this.noteOnInflight.get(channelId);
    if (!inflight) {
      inflight = new Set();
      this.noteOnInflight.set(channelId, inflight);
    }
    inflight.add(midi);
    await this.unlock();
    // 解锁期间已经松手 → 丢弃这次 attack，绝不留下无主延音
    const offed = this.noteOffWaiting.get(channelId)?.delete(midi) ?? false;
    inflight.delete(midi);
    if (offed) return;

    const nodes = this.channels.get(channelId);
    if (!nodes) return;
    const ch = nodes.channel;
    const route = resolveSourceMode(ch);
    const vel = Math.min(1, Math.max(0.01, velocity / 127));
    const now = Tone.now() + 0.01;

    // 采样延音：sourceMode 允许且键已加载；未加载则后台补载并回退合成器
    let sampleOk = false;
    if (nodes.sample && route.useSample) {
      if (nodes.sample.attack(midi, now, vel)) sampleOk = true;
      else void nodes.sample.prepare([midi]);
    }
    if (!route.useSynth && sampleOk) return;
    if (!nodes.poly1 || !nodes.poly2) return;

    const { f1, f2 } = this.oscFreqs(ch.synthParams, midi);
    let held = this.heldFreqs.get(channelId);
    if (!held) {
      held = new Map();
      this.heldFreqs.set(channelId, held);
    }
    held.set(midi, { f1, f2 });
    nodes.poly1.triggerAttack(f1, now, vel);
    nodes.poly2.triggerAttack(f2, now, vel);
  }

  /** 虚拟键盘松开（采样延音与双振荡器都精准 release；在途 noteOn 会被作废） */
  noteOff(channelId: string, midi: number): void {
    const nodes = this.channels.get(channelId);
    nodes?.sample?.release(midi);
    const held = this.heldFreqs.get(channelId);
    const freqs = held?.get(midi);
    if (freqs) {
      held!.delete(midi);
      nodes?.poly1?.triggerRelease(freqs.f1);
      nodes?.poly2?.triggerRelease(freqs.f2);
    } else if (this.noteOnInflight.get(channelId)?.has(midi)) {
      // attack 还在 await unlock 路上：记下松手，落地时作废
      let waiting = this.noteOffWaiting.get(channelId);
      if (!waiting) {
        waiting = new Set();
        this.noteOffWaiting.set(channelId, waiting);
      }
      waiting.add(midi);
    }
  }

  /* ============================================================
   * 信号链构建 / 实时更新
   * ============================================================ */

  /** 混音轨节点（一次性创建，FX 链按需重建；每轨挂 Meter 供电平表） */
  private ensureTracks(proj: Project): void {
    for (const t of proj.mixerTracks) {
      if (this.tracks.has(t.id)) continue;
      const input = new Tone.Gain(1);
      const fader = new Tone.Gain(1);
      const panner = new Tone.Panner(0);
      const gate = new Tone.Gain(1);
      input.connect(fader); // 无 FX 时直通；rebuildTrackFx 会重接
      fader.connect(panner);
      panner.connect(gate);
      // 非 master 轨：gate 后分接轨道电平表（静音/独奏状态直接反映在表上）
      const meter = t.id === MASTER_ID ? null : new Tone.Meter({ smoothing: 0.75 });
      if (meter) gate.connect(meter);
      this.tracks.set(t.id, {
        input,
        fader,
        panner,
        gate,
        gateOn: true,
        fxById: new Map(),
        fxSig: '',
        meter,
      });
    }
    // 普通轨 gate → Master input（master 可能后建，统一在二遍连接）
    const master = this.tracks.get(MASTER_ID);
    if (master) {
      for (const [id, t] of this.tracks) {
        if (id !== MASTER_ID) t.gate.connect(master.input);
      }
    }
  }

  /** 通道结构签名（kind/鼓类型/路由/鼓调音/采样乐器变化 → 仅重建该通道音源） */
  private channelSig(c: Channel): string {
    return [
      c.kind,
      c.drumType ?? '',
      c.mixerTrackId,
      c.sampleInstrument ?? '',
      c.kind === 'drum' ? JSON.stringify(c.drumParams ?? {}) : '',
    ].join(':');
  }

  /** 通道音源增量同步：结构/鼓调音变化仅重建对应通道，合成器参数原地更新 */
  private rebuildChannels(proj: Project): void {
    this.ensureTracks(proj);
    const seen = new Set<string>();
    for (const c of proj.channels) {
      seen.add(c.id);
      const sig = this.channelSig(c);
      const nodes = this.channels.get(c.id);
      if (nodes) {
        if (nodes.sig === sig) {
          nodes.channel = c;
          this.applyChannelParams(c);
          continue;
        }
        this.disposeChannel(nodes);
        this.channels.delete(c.id);
      }
      const track = this.tracks.get(c.mixerTrackId) ?? this.tracks.get(MASTER_ID);
      if (!track) continue;
      const fresh = this.createChannel(c, sig);
      fresh.panner.connect(track.input);
      this.channels.set(c.id, fresh);
      this.applyChannelParams(c);
    }
    // 清理已删除的通道
    for (const [id, nodes] of this.channels) {
      if (!seen.has(id)) {
        this.disposeChannel(nodes);
        this.channels.delete(id);
      }
    }
  }

  private createChannel(c: Channel, sig: string): ChannelNodes {
    const gain = new Tone.Gain(1);
    const panner = new Tone.Panner(0);
    gain.connect(panner);
    if (c.kind === 'drum' && c.drumType) {
      const drum = createDrumVoice(c.drumType, c.drumParams ?? {});
      drum.output.connect(gain);
      return {
        gain,
        panner,
        drum,
        poly1: null,
        poly2: null,
        osc1Gain: null,
        osc2Gain: null,
        sample: null,
        sig,
        paramSig: '',
        channel: c,
      };
    }
    // 双振荡器：两条独立 MonoSynth 声部，各自电平 gain 汇入通道
    const poly1 = new Tone.PolySynth(Tone.MonoSynth, oscToOptions(c.synthParams, 1));
    const poly2 = new Tone.PolySynth(Tone.MonoSynth, oscToOptions(c.synthParams, 2));
    const osc1Gain = new Tone.Gain(oscLevel(c.synthParams, 1));
    const osc2Gain = new Tone.Gain(oscLevel(c.synthParams, 2));
    poly1.connect(osc1Gain);
    osc1Gain.connect(gain);
    poly2.connect(osc2Gain);
    osc2Gain.connect(gain);
    const sample = c.sampleInstrument ? new SampleVoice(c.sampleInstrument) : null;
    if (sample) sample.output.connect(gain);
    return {
      gain,
      panner,
      drum: null,
      poly1,
      poly2,
      osc1Gain,
      osc2Gain,
      sample,
      sig,
      paramSig: '',
      channel: c,
    };
  }

  /** 合成器参数 + 声源路由同步：振荡器波形/八度/失谐、滤波、ADSR、电平全部实时生效 */
  private applyChannelParams(c: Channel): void {
    const nodes = this.channels.get(c.id);
    if (!nodes || !c.synthParams) return;
    const p = c.synthParams;
    const route = resolveSourceMode(c);
    const sig = `${route.mode}|${JSON.stringify(p)}`;
    if (sig === nodes.paramSig) return;
    nodes.paramSig = sig;
    if (!nodes.poly1 || !nodes.poly2) return;
    nodes.poly1.set(oscToOptions(p, 1));
    nodes.poly2.set(oscToOptions(p, 2));
    // hybrid：采样与合成叠加时压低合成层，避免总电平过载
    const synthTrim = route.useSample && route.useSynth ? HYBRID_SYNTH_TRIM : 1;
    nodes.osc1Gain?.gain.rampTo(p.osc1Level * synthTrim, 0.02);
    nodes.osc2Gain?.gain.rampTo(p.osc2Level * synthTrim, 0.02);
    nodes.gain.gain.rampTo(p.volume * p.volume, 0.02);
  }

  private disposeChannel(nodes: ChannelNodes): void {
    nodes.drum?.dispose();
    nodes.poly1?.dispose();
    nodes.poly2?.dispose();
    nodes.osc1Gain?.dispose();
    nodes.osc2Gain?.dispose();
    nodes.sample?.dispose();
    nodes.gain.dispose();
    nodes.panner.dispose();
  }

  /**
   * 采样预载：只在「采样通道集合」或「pattern.notes 引用」真正变化时重扫，
   * 拖推子 / 改步进等不触碰音符的编辑不再遍历全部 pattern。
   */
  private syncSampledNotes(proj: Project): void {
    const sampleKey = proj.channels
      .filter((c) => c.kind === 'synth' && c.sampleInstrument)
      .map((c) => `${c.id}:${c.sampleInstrument}`)
      .join('|');
    const sampleSetChanged = sampleKey !== this.sampleKey;
    if (!sampleSetChanged) {
      let notesChanged = false;
      for (const p of proj.patterns) {
        if (this.notesRefs.get(p.id) !== p.notes) {
          notesChanged = true;
          break;
        }
      }
      if (!notesChanged) return;
    }
    this.sampleKey = sampleKey;
    this.notesRefs = new Map(proj.patterns.map((p) => [p.id, p.notes]));
    const midisByChannel = new Map<string, Set<number>>();
    for (const p of proj.patterns) {
      for (const n of p.notes) {
        let set = midisByChannel.get(n.channelId);
        if (!set) {
          set = new Set();
          midisByChannel.set(n.channelId, set);
        }
        set.add(n.pitch);
      }
    }
    for (const c of proj.channels) {
      const nodes = this.channels.get(c.id);
      if (!nodes?.sample) continue;
      const midis = midisByChannel.get(c.id);
      if (midis?.size) void nodes.sample.prepare([...midis]);
    }
  }

  /**
   * 混音实时应用：BPM / FX 链（结构变化重建、参数变化原地调） / Fader / Pan / 静音独奏门。
   * prev 存在时只处理引用变化的轨道（拖一条推子不再遍历全部轨道），静音门按状态变化 ramp。
   */
  private applyMix(proj: Project, prev: Project | null): void {
    this.ensureTracks(proj);
    const transport = Tone.getTransport();
    if (Math.abs(transport.bpm.value - proj.bpm) > 0.01) {
      transport.bpm.rampTo(proj.bpm, 0.05); // 播放中实时生效
    }
    const prevById = prev ? new Map(prev.mixerTracks.map((t) => [t.id, t])) : null;
    for (const t of proj.mixerTracks) {
      if (prevById?.get(t.id) === t) continue;
      const nodes = this.tracks.get(t.id);
      if (!nodes) continue;
      const active = t.effects.filter((e) => !e.bypass);
      const sig = active.map((e) => `${e.id}:${e.type}`).join('|');
      if (sig !== nodes.fxSig) this.rebuildTrackFx(nodes, active);
      else {
        for (const e of active) {
          const n = nodes.fxById.get(e.id);
          if (n) applyFxParams(n, e.type, e.params);
        }
      }
      nodes.fader.gain.rampTo(t.volume * t.volume, 0.03);
      nodes.panner.pan.rampTo(t.pan, 0.03);
    }
    // 静音/独奏门：任一轨独奏时，其余非独奏轨静音（Master 只受自身 mute 影响）
    const anySolo = proj.mixerTracks.some((t) => t.id !== MASTER_ID && t.solo);
    for (const t of proj.mixerTracks) {
      const nodes = this.tracks.get(t.id);
      if (!nodes) continue;
      const silent = t.mute || (t.id !== MASTER_ID && anySolo && !t.solo);
      const gateOn = !silent;
      if (nodes.gateOn !== gateOn) {
        nodes.gateOn = gateOn;
        nodes.gate.gain.rampTo(gateOn ? 1 : 0, 0.02);
      }
    }
  }

  /** FX 链重建（旁路切换 / 增删效果器时） */
  private rebuildTrackFx(nodes: TrackNodes, active: FxInstance[]): void {
    nodes.input.disconnect();
    for (const n of nodes.fxById.values()) n.dispose();
    nodes.fxById.clear();
    let cursor: Tone.ToneAudioNode = nodes.input;
    for (const e of active) {
      const n = createFx(e.type, e.params);
      cursor.connect(n);
      cursor = n;
      nodes.fxById.set(e.id, n);
    }
    cursor.connect(nodes.fader);
    nodes.fxSig = active.map((e) => `${e.id}:${e.type}`).join('|');
  }

  /** 循环配置（Pattern 模式：Pattern 长度 × 重复遍数；Song 模式：整曲；不循环播完即停） */
  private applyLoop(force = false): void {
    const ui = useUiStore.getState();
    const proj = useProjectStore.getState();
    const pat = proj.patterns.find((p) => p.id === proj.currentPatternId);
    const patBars = pat?.bars ?? 1;
    /* Pattern 模式的循环区间至少覆盖整个 Pattern，重复选择器是「再播几遍」；
       Song 模式整曲循环，重复选择器不参与 */
    const regionBars =
      ui.playMode === 'song' ? songEndBars(proj) : patBars * ui.loopBars;
    const regionSteps = regionBars * 16;
    this.loopCtx = { loopOn: ui.loopOn, steps: regionSteps };

    const sig = `${ui.loopOn}|${ui.playMode}|${regionBars}|${proj.currentPatternId}`;
    if (!force && sig === this.loopSig) return;
    const changed = sig !== this.loopSig;
    this.loopSig = sig;

    const transport = Tone.getTransport();
    transport.loop = ui.loopOn;
    if (ui.loopOn) {
      transport.loopStart = 0;
      transport.loopEnd = `${regionBars}m`;
    }
    // 播放中调整循环区 / 切换 Pattern → 依据当前 Transport 位置重同步步进计数
    if (changed && transport.state === 'started') {
      const ticksPerStep = transport.PPQ / 4;
      this.step = Math.max(0, Math.floor(transport.ticks / ticksPerStep) % regionSteps);
    }
  }

  /* ============================================================
   * 分析器（电平表 / 频谱）
   * ============================================================ */

  /** Master 电平 0-1 */
  getMasterLevel(): number {
    if (!this.meter) return 0;
    const v = this.meter.getValue();
    const db = typeof v === 'number' ? v : (v[0] ?? -Infinity);
    return Math.min(1, Math.max(0, Math.pow(10, db / 20) * 1.25));
  }

  /** 轨道电平 0-1（Master 复用链尾电平） */
  getTrackLevel(trackId: string): number {
    if (trackId === MASTER_ID) return this.getMasterLevel();
    const m = this.tracks.get(trackId)?.meter;
    if (!m) return 0;
    const v = m.getValue();
    const db = typeof v === 'number' ? v : (v[0] ?? -Infinity);
    return Math.min(1, Math.max(0, Math.pow(10, db / 20) * 1.25));
  }

  /** Master 频谱（dB 值数组，供频谱显示） */
  getSpectrum(): Float32Array {
    if (!this.analyser) return new Float32Array(64);
    const v = this.analyser.getValue();
    return v instanceof Float32Array ? v : (v[0] ?? new Float32Array(64));
  }

  /**
   * 订阅指定轨道的实时电平（'master' 或 trackId）。
   * 单条 RAF 循环 + ~30fps 节流；同一帧内多个订阅者读同一轨道只计算一次；
   * 无订阅者时循环自动停止。返回取消函数。
   */
  subscribeLevels(ids: string[], cb: LevelListener): () => void {
    const key = ++this.levelSeq;
    this.levelSubs.set(key, { ids, cb });
    if (!this.levelRaf) {
      this.levelLast = -1e9;
      this.levelRaf = requestAnimationFrame(this.levelTick);
    }
    return () => {
      this.levelSubs.delete(key);
    };
  }

  private levelTick = (now: number): void => {
    if (this.levelSubs.size === 0) {
      this.levelRaf = 0;
      return;
    }
    this.levelRaf = requestAnimationFrame(this.levelTick);
    if (now - this.levelLast < LEVEL_INTERVAL_MS) return;
    this.levelLast = now;
    const cache = new Map<string, number>();
    const read = (id: string): number => {
      const hit = cache.get(id);
      if (hit !== undefined) return hit;
      const v = this.getTrackLevel(id === 'master' ? MASTER_ID : id);
      cache.set(id, v);
      return v;
    };
    for (const sub of this.levelSubs.values()) {
      const out: LevelSnapshot = {};
      for (const id of sub.ids) out[id] = read(id);
      sub.cb(out);
    }
  };
}

/** 全局引擎单例 */
export const engine = new AudioEngine();
