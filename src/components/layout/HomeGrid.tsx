/**
 * 首页总览：模块控制台（手机 2×4、桌面 4×2）
 * 每块 = 暗场面板 + 模块色环境光 + 编号 / 热键 + 微缩仪表图形 + 名称与描述
 * 点击经 Framer Motion layoutId + spring 放大为模块工作区
 */
import { motion } from 'framer-motion';
import { useUiStore } from '../../stores/uiStore';
import { useT } from '../../i18n/ui';
import { preloadModule } from './ModuleWorkspace';
import { ModuleGlyph } from './ModuleGlyph';
import { MODULES, type ModuleDef } from './modules';

const SPRING = { type: 'spring', stiffness: 300, damping: 26 } as const;

function Tile({ m, index }: { m: ModuleDef; index: number }) {
  const setView = useUiStore((s) => s.setView);
  const isPlaying = useUiStore((s) => s.isPlaying);
  const t = useT();

  return (
    <motion.button
      type="button"
      layoutId={`module-${m.id}`}
      onClick={() => setView(m.id)}
      onPointerEnter={() => preloadModule(m.id)}
      onFocus={() => preloadModule(m.id)}
      aria-label={t.nav.enter(m.label)}
      initial={false}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985 }}
      transition={SPRING}
      className="group relative flex min-h-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-ink/10 bg-card p-3.5 text-left transition-colors select-none hover:border-ink/20 md:p-4"
      style={{ boxShadow: 'inset 0 1px 0 rgba(232,236,246,0.05), var(--shadow-hard)' }}
    >
      {/* 模块色环境光：静态很淡，hover 提亮 */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-20 -right-14 h-48 w-48 rounded-full opacity-[0.13] blur-3xl transition-opacity duration-300 group-hover:opacity-[0.3]"
        style={{ background: m.color }}
      />
      {/* 底边信号线：hover 时点亮 */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-6 bottom-0 h-px opacity-0 transition-opacity duration-300 group-hover:opacity-80"
        style={{
          background: `linear-gradient(to right, transparent, ${m.color}, transparent)`,
          boxShadow: `0 0 10px ${m.color}`,
        }}
      />

      {/* 顶部：编号 + 播放点 + 热键 */}
      <div className="relative flex w-full items-center gap-2">
        <span className="font-mono text-[11px] tracking-[0.18em] text-fg-faint">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span
          aria-hidden
          className="h-1.5 w-1.5 rounded-full transition-opacity duration-300"
          style={{
            background: m.color,
            boxShadow: isPlaying ? `0 0 8px ${m.color}` : undefined,
            opacity: isPlaying ? 1 : 0.45,
          }}
        />
        <span className="ml-auto rounded-md border border-ink/12 bg-ink/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-fg-muted">
          {t.nav.keyHint(m.hotkey)}
        </span>
      </div>

      {/* 微缩仪表图形 */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center py-2 md:py-3">
        <ModuleGlyph id={m.id} color={m.color} />
      </div>

      {/* 名称 + 描述 */}
      <div className="relative flex w-full min-w-0 flex-col gap-1">
        <h2 className="truncate text-base leading-tight font-extrabold tracking-tight text-ink md:text-lg">
          {m.label}
        </h2>
        <span className="label-caps truncate">{t.modules.desc[m.id]}</span>
      </div>
    </motion.button>
  );
}

export function HomeGrid() {
  return (
    <div className="grid h-full grid-cols-2 auto-rows-[minmax(150px,1fr)] content-start gap-2.5 overflow-y-auto md:grid-cols-4 md:grid-rows-2 md:auto-rows-fr md:gap-4 md:overflow-hidden">
      {MODULES.map((m, i) => (
        <Tile key={m.id} m={m} index={i} />
      ))}
    </div>
  );
}
