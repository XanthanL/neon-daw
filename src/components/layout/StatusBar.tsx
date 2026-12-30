/**
 * 底部状态栏：时间码 bar:beat:step（等宽数字）、Pattern/Song 模式、
 * 循环长度、节拍器与播放状态 —— 暗场仪表读数条
 */
import { Timer } from 'lucide-react';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { useT } from '../../i18n/ui';

export function StatusBar() {
  const isPlaying = useUiStore((s) => s.isPlaying);
  const playMode = useUiStore((s) => s.playMode);
  const step = useUiStore((s) => s.currentStep);
  const loopOn = useUiStore((s) => s.loopOn);
  const loopBars = useUiStore((s) => s.loopBars);
  const metronomeOn = useUiStore((s) => s.metronomeOn);
  const bpm = useProjectStore((s) => s.bpm);
  const t = useT();
  const pattern = useProjectStore((s) =>
    s.patterns.find((p) => p.id === s.currentPatternId),
  );

  /* 16 分音符网格 → bar:beat:step（1 基） */
  const bar = Math.floor(step / 16) + 1;
  const beat = Math.floor((step % 16) / 4) + 1;
  const sixteenth = (step % 4) + 1;

  /* 与 engine.applyLoop 同规则：Pattern 模式循环 = Pattern 长度 × 重复遍数，Song 模式整曲 */
  const loopText =
    playMode === 'song'
      ? t.statusbar.loopWhole
      : loopBars === 1
        ? t.statusbar.loopBars(pattern?.bars ?? 1)
        : t.statusbar.loopBarsReps(pattern?.bars ?? 1, loopBars);

  return (
    <footer className="z-10 flex items-center gap-2 overflow-hidden border-t border-ink/10 bg-bg-warm/80 px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap text-fg-muted backdrop-blur-md select-none md:gap-4 md:px-4 md:text-xs">
      <span className="flex shrink-0 items-center gap-1.5 font-mono font-extrabold text-ink tabular-nums">
        <span
          className={`h-1.5 w-1.5 rounded-full transition-colors ${
            isPlaying
              ? 'bg-neon-cyan shadow-glow-cyan'
              : 'bg-ink/25'
          }`}
        />
        {String(bar).padStart(2, '0')}:{beat}:{sixteenth}
      </span>

      <span
        className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-[0.14em] uppercase ${
          playMode === 'song'
            ? 'border-neon-green/40 bg-neon-green/10 text-neon-green'
            : 'border-ink/15 bg-ink/5 text-ink/80'
        }`}
      >
        {playMode}
      </span>
      {playMode === 'pattern' && (
        <span className="min-w-0 shrink truncate">PAT · {pattern?.name ?? '—'}</span>
      )}
      {loopOn && <span className="shrink-0 tabular-nums">{loopText}</span>}
      {metronomeOn && (
        <span className="flex shrink-0 items-center gap-1 text-ink">
          <Timer className="h-3 w-3" /> {t.statusbar.click}
        </span>
      )}

      <span className="ml-auto shrink-0 font-mono text-fg-faint tabular-nums">
        {bpm} BPM · NeonDAW
      </span>
    </footer>
  );
}
