import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Tooltip, type TooltipSide } from './Tooltip';

export interface IconButtonProps {
  children: ReactNode;
  /** aria-label 与默认 tooltip 文案 */
  label: string;
  onClick?: () => void;
  /** 激活态：信号色描边 + 淡填充 + 辉光 */
  active?: boolean;
  /** 激活信号色（CSS color） */
  activeColor?: string;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  tooltipSide?: TooltipSide;
  className?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8 [&>svg]:h-4 [&>svg]:w-4',
  md: 'h-10 w-10 [&>svg]:h-5 [&>svg]:w-5',
  lg: 'h-12 w-12 [&>svg]:h-6 [&>svg]:w-6',
} as const;

const SPRING = { type: 'spring', stiffness: 340, damping: 24 } as const;

/** 由信号色派生不同透明度的同色（color-mix，现代浏览器原生支持） */
const alpha = (color: string, pct: number) =>
  `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/**
 * 暗场仪表按钮：
 * 深面 + 1px 发丝边；激活 = 信号色淡填充 + 信号色描边 + 外发光；按压缩小回弹
 */
export function IconButton({
  children,
  label,
  onClick,
  active = false,
  activeColor = '#00E5FF',
  size = 'md',
  disabled = false,
  tooltipSide = 'top',
  className = '',
}: IconButtonProps) {
  const restStyle = active
    ? {
        backgroundColor: alpha(activeColor, 14),
        borderColor: alpha(activeColor, 70),
        color: activeColor,
        boxShadow: `0 0 18px -4px ${alpha(activeColor, 55)}, inset 0 1px 0 rgba(255,255,255,0.06)`,
      }
    : {
        backgroundColor: 'rgba(232,236,246,0.045)',
        borderColor: 'rgba(232,236,246,0.12)',
        color: 'rgba(232,236,246,0.82)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.05)',
      };

  const hoverStyle = active
    ? {
        backgroundColor: alpha(activeColor, 20),
        borderColor: alpha(activeColor, 88),
        boxShadow: `0 0 24px -4px ${alpha(activeColor, 70)}, inset 0 1px 0 rgba(255,255,255,0.08)`,
      }
    : {
        backgroundColor: 'rgba(232,236,246,0.09)',
        borderColor: 'rgba(232,236,246,0.24)',
        color: '#e8ecf6',
      };

  return (
    <Tooltip content={label} side={tooltipSide} enabled={!disabled} className="shrink-0">
      <motion.button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        initial={false}
        style={restStyle}
        whileHover={disabled ? undefined : hoverStyle}
        whileTap={disabled ? undefined : { scale: 0.93, transition: { duration: 0.06 } }}
        transition={SPRING}
        className={`${sizeClasses[size]} ${
          disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
        } inline-flex items-center justify-center rounded-xl border transition-colors select-none active:cursor-grabbing ${className}`}
      >
        {children}
      </motion.button>
    </Tooltip>
  );
}
