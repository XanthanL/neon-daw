/**
 * 左侧竖直导航栏（60px）：
 * 顶部光盘 Logo（暗场：深面圆盘 + 同心环 + 中心信号点，播放时旋转 + 脉动，点击回首页）
 * + 八个模块图标竖排（hover Tooltip、当前模块以模块色描边 + 淡填充 + 左侧光条点亮）
 */
import { motion } from 'framer-motion';
import { useUiStore } from '../../stores/uiStore';
import { useT } from '../../i18n/ui';
import { Tooltip } from '../ui/Tooltip';
import { MODULES } from './modules';

const SPRING = { type: 'spring', stiffness: 300, damping: 20 } as const;

/** 光盘 Logo：播放时旋转 + 中心信号点呼吸脉动（桌面竖栏 / 移动抽屉 / 移动顶栏共用） */
export function DiscLogo({
  onClick,
  label,
  tooltipSide = 'right',
  className = '',
}: {
  /** 点击行为；默认回首页（桌面竖栏），移动端顶栏用它开合抽屉 */
  onClick?: () => void;
  label?: string;
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
  className?: string;
}) {
  const isPlaying = useUiStore((s) => s.isPlaying);
  const goHome = useUiStore((s) => s.goHome);
  const t = useT();
  const handleClick = onClick ?? goHome;
  const aria = label ?? t.nav.home;

  return (
    <Tooltip content={aria} side={tooltipSide}>
      <motion.button
        type="button"
        aria-label={aria}
        onClick={handleClick}
        initial={false}
        animate={isPlaying ? { rotate: 360 } : { rotate: 0 }}
        transition={
          isPlaying
            ? { repeat: Infinity, duration: 2.4, ease: 'linear' }
            : SPRING
        }
        whileTap={{ scale: 0.92 }}
        className={`relative h-11 w-11 shrink-0 cursor-pointer rounded-full border border-ink/25 select-none ${className}`}
        style={{
          background: 'radial-gradient(circle at 35% 25%, #262d40 0%, #141824 60%, #0c0f17 100%)',
          boxShadow: isPlaying
            ? '0 0 22px -6px rgba(0, 229, 255, 0.65), inset 0 1px 0 rgba(255,255,255,0.08)'
            : 'inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 16px -10px #000',
        }}
      >
        {/* 光盘纹路 */}
        <div className="absolute inset-[12%] rounded-full border border-ink/10" />
        <div className="absolute inset-[26%] rounded-full border border-ink/15" />
        {/* 旋转标记点（让旋转可见） */}
        <div className="absolute top-[14%] left-[30%] h-1.5 w-1.5 rounded-full bg-ink/40" />
        {/* 中心盘 */}
        <div className="absolute inset-[34%] rounded-full border border-ink/25 bg-bg" />
        {/* 中心信号点：呼吸脉动 */}
        <motion.div
          initial={false}
          animate={isPlaying ? { scale: [1, 1.5, 1] } : { scale: 1 }}
          transition={
            isPlaying
              ? { repeat: Infinity, duration: 1.1, ease: 'easeInOut' }
              : { duration: 0.2 }
          }
          className="absolute top-1/2 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-cyan"
          style={{ boxShadow: '0 0 10px rgba(0, 229, 255, 0.9)' }}
        />
      </motion.button>
    </Tooltip>
  );
}

export function SideNav() {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const t = useT();

  return (
    <aside className="z-20 hidden w-[60px] shrink-0 flex-col items-center gap-3 border-r border-ink/10 bg-bg-warm/80 py-3 backdrop-blur-md md:flex">
      <DiscLogo />
      <div className="h-px w-7 bg-ink/10" />

      <nav
        className="rail-nav flex min-h-0 w-full flex-1 flex-col items-center gap-2"
        aria-label={t.nav.moduleNav}
      >
        {MODULES.map((m, i) => {
          const Icon = m.icon;
          const active = view === m.id;
          return (
            <Tooltip key={m.id} content={`${m.label} · ${i + 1}`} side="right">
              <motion.button
                type="button"
                aria-label={m.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => setView(m.id)}
                initial={false}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.93 }}
                transition={SPRING}
                className={`relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors select-none ${
                  active
                    ? ''
                    : 'border-transparent text-fg-muted hover:border-ink/10 hover:bg-ink/5 hover:text-ink'
                }`}
                style={
                  active
                    ? {
                        color: m.color,
                        backgroundColor: `color-mix(in srgb, ${m.color} 12%, transparent)`,
                        borderColor: `color-mix(in srgb, ${m.color} 45%, transparent)`,
                        boxShadow: `0 0 18px -6px ${m.color}, inset 0 1px 0 rgba(255,255,255,0.05)`,
                      }
                    : undefined
                }
              >
                {active && (
                  <span
                    aria-hidden
                    className="absolute top-1/2 -left-[15px] h-5 w-[3px] -translate-y-1/2 rounded-full"
                    style={{ background: m.color, boxShadow: `0 0 8px ${m.color}` }}
                  />
                )}
                <Icon className="h-5 w-5" strokeWidth={2.2} />
              </motion.button>
            </Tooltip>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col items-center gap-1 pb-1">
        <span
          className="h-2 w-2 rounded-full bg-neon-cyan"
          style={{ boxShadow: '0 0 8px rgba(0,229,255,0.8)' }}
        />
        <span className="font-mono text-[9px] tracking-widest text-fg-faint uppercase">
          v0.1
        </span>
      </div>
    </aside>
  );
}
