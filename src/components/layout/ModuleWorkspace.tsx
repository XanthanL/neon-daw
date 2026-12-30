/**
 * 模块工作区容器：与首页方块共享 layoutId，点击方块后 spring 弹性放大为完整工作视图。
 * 八个模块全部按需懒加载（各自独立 chunk：Tone 引擎、Random 生成器与曲风数据不再进首屏包）；
 * 首页 hover / focus 时由 preloadModule 预取对应 chunk，点击进入零等待。
 */
import { lazy, Suspense, type ComponentType } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useProjectStore } from '../../stores/projectStore';
import type { ViewModule } from '../../stores/uiStore';
import { useT, type Dict } from '../../i18n/ui';
import { moduleByView, type ModuleDef, type ModuleId } from './modules';

const loaders = {
  channelRack: () => import('../ChannelRack/ChannelRack'),
  pianoRoll: () => import('../PianoRoll/PianoRoll'),
  mixer: () => import('../Mixer/Mixer'),
  synth: () => import('../Synth/Synth'),
  song: () => import('../Song/Song'),
  keyboard: () => import('../Keyboard/LiveKeys'),
  random: () => import('../Random/RandomDraw'),
  files: () => import('../Files/Files'),
} satisfies Record<ModuleId, () => Promise<unknown>>;

/** 预加载某模块的代码块（首页 hover / focus 时调用，点击进入零等待） */
export function preloadModule(id: ModuleId): void {
  void loaders[id]();
}

const BODIES: Record<ModuleId, ComponentType> = {
  channelRack: lazy(() => loaders.channelRack().then((m) => ({ default: m.ChannelRack }))),
  pianoRoll: lazy(() => loaders.pianoRoll().then((m) => ({ default: m.PianoRoll }))),
  mixer: lazy(() => loaders.mixer().then((m) => ({ default: m.Mixer }))),
  synth: lazy(() => loaders.synth().then((m) => ({ default: m.Synth }))),
  song: lazy(() => loaders.song().then((m) => ({ default: m.Song }))),
  keyboard: lazy(() => loaders.keyboard().then((m) => ({ default: m.LiveKeys }))),
  random: lazy(() => loaders.random().then((m) => ({ default: m.RandomDraw }))),
  files: lazy(() => loaders.files().then((m) => ({ default: m.Files }))),
};

const SPRING = { type: 'spring', stiffness: 300, damping: 26 } as const;

/** 模块实时统计（从工程数据读取原始数值，交由 UI 本地化） */
function useModuleStatCount(id: ModuleDef['id']): number {
  return useProjectStore((s) => {
    const pat = s.patterns.find((p) => p.id === s.currentPatternId);
    switch (id) {
      case 'channelRack':
        return s.channels.length;
      case 'pianoRoll':
        return pat?.notes.length ?? 0;
      case 'mixer':
        return s.mixerTracks.length;
      case 'synth':
        return s.channels.filter((c) => c.kind === 'synth').length;
      case 'song':
        return s.song.tracks.reduce((a, t) => a + t.clips.length, 0);
      case 'keyboard':
        return s.channels.filter((c) => c.kind === 'synth').length;
      default:
        return s.patterns.length;
    }
  });
}

const STAT_FMT: Record<ModuleId, (t: Dict, n: number) => string> = {
  channelRack: (t, n) => t.modules.statChannels(n),
  pianoRoll: (t, n) => t.modules.statNotes(n),
  mixer: (t, n) => t.modules.statTracks(n),
  synth: (t, n) => t.modules.statSynths(n),
  song: (t, n) => t.modules.statClips(n),
  keyboard: (t, n) => t.modules.statVoices(n),
  random: (t, n) => t.modules.statPatterns(n),
  files: (t, n) => t.modules.statPatterns(n),
};

function WorkspaceHeader({ m }: { m: ModuleDef }) {
  const count = useModuleStatCount(m.id);
  const t = useT();
  const Icon = m.icon;

  return (
    <header className="flex items-center gap-3 border-b border-ink/10 bg-bg-warm/50 px-3 py-2.5 md:px-5 md:py-3">
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border select-none"
        style={{
          color: m.color,
          backgroundColor: `color-mix(in srgb, ${m.color} 13%, transparent)`,
          borderColor: `color-mix(in srgb, ${m.color} 45%, transparent)`,
          boxShadow: `0 0 20px -8px ${m.color}, inset 0 1px 0 rgba(255,255,255,0.06)`,
        }}
      >
        <Icon className="h-5 w-5" strokeWidth={2.2} />
      </span>
      <div className="flex min-w-0 flex-col">
        <h1 className="text-base leading-tight font-extrabold tracking-tight text-ink md:text-lg">
          {m.label}
        </h1>
        <span className="label-caps truncate">{t.modules.desc[m.id]}</span>
      </div>
      <div className="ml-auto flex shrink-0 items-center">
        <span className="sticker-sandwich px-2.5 py-1 font-mono text-[11px] font-bold tracking-wide text-ink tabular-nums">
          {STAT_FMT[m.id](t, count)}
        </span>
      </div>
    </header>
  );
}

/** 懒加载 chunk 取回期间的占位（模块级脉冲点，无文案） */
function ModuleFallback({ color }: { color: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center" aria-busy="true">
      <span
        className="h-2.5 w-2.5 animate-ping rounded-full"
        style={{ background: color, boxShadow: `0 0 14px ${color}` }}
      />
    </div>
  );
}

export function ModuleWorkspace({ module }: { module: ViewModule }) {
  const def = moduleByView(module);
  if (!def) return null;
  const Body = BODIES[def.id];

  return (
    <motion.div
      layoutId={`module-${def.id}`}
      transition={SPRING}
      className="card-sandwich flex h-full min-h-0 flex-col overflow-hidden"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={def.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.16, ease: [0.33, 1, 0.68, 1] }}
          className="flex h-full min-h-0 flex-col"
        >
          <WorkspaceHeader m={def} />
          <Suspense fallback={<ModuleFallback color={def.color} />}>
            <Body />
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}
