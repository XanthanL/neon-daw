/**
 * 首页模块微缩示意：每个模块一块极简「仪表图形」，用模块信号色绘制。
 * 纯 SVG、无状态，只负责告诉眼睛「这块面板是干什么的」。
 */
import type { ModuleId } from './modules';

const VIEW = '0 0 128 64';

/** 未点亮的槽位（叠在模块色上的低透明底） */
const DIM = 'rgba(232,236,246,0.10)';

function Rack({ color }: { color: string }) {
  const rows = [
    [1, 0, 1, 0, 1, 0, 1, 0],
    [0, 0, 1, 0, 0, 0, 1, 0],
    [0, 1, 0, 1, 0, 1, 0, 1],
    [0, 0, 0, 0, 1, 0, 0, 0],
  ];
  return (
    <g>
      {rows.map((row, r) =>
        row.map((on, c) => (
          <rect
            key={`${r}-${c}`}
            x={10 + c * 14}
            y={10 + r * 12}
            width={10}
            height={7}
            rx={2}
            fill={on ? color : DIM}
            opacity={on ? 0.9 : 1}
          />
        )),
      )}
    </g>
  );
}

function Roll({ color }: { color: string }) {
  const notes = [
    { x: 16, y: 12, w: 26 },
    { x: 30, y: 20, w: 18 },
    { x: 52, y: 28, w: 30 },
    { x: 70, y: 36, w: 22 },
    { x: 86, y: 20, w: 28 },
    { x: 100, y: 44, w: 18 },
  ];
  return (
    <g>
      {[12, 20, 28, 36, 44].map((y) => (
        <line key={y} x1={8} x2={120} y1={y - 2} y2={y - 2} stroke="rgba(232,236,246,0.07)" />
      ))}
      {notes.map((n, i) => (
        <rect
          key={i}
          x={n.x}
          y={n.y}
          width={n.w}
          height={5}
          rx={2.5}
          fill={color}
          opacity={0.55 + (i % 3) * 0.18}
        />
      ))}
      <line x1={78} x2={78} y1={4} y2={58} stroke={color} strokeWidth={1.2} opacity={0.75} />
    </g>
  );
}

function Mix({ color }: { color: string }) {
  const cols = [
    { x: 16, h: 0.62 },
    { x: 44, h: 0.34 },
    { x: 72, h: 0.78 },
    { x: 100, h: 0.5 },
  ];
  return (
    <g>
      {cols.map((c, i) => {
        const top = 8;
        const h = 44;
        const capY = top + h * (1 - c.h) - 3;
        return (
          <g key={i}>
            <rect x={c.x + 5} y={top} width={4} height={h} rx={2} fill={DIM} />
            <rect
              x={c.x + 5}
              y={top + h * (1 - c.h)}
              width={4}
              height={h * c.h}
              rx={2}
              fill={color}
              opacity={0.75}
            />
            <rect
              x={c.x - 2}
              y={capY}
              width={18}
              height={7}
              rx={2.5}
              fill="#1a1f2e"
              stroke={color}
              strokeWidth={1}
            />
          </g>
        );
      })}
    </g>
  );
}

function Wave({ color }: { color: string }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path
        d="M8 32 C 16 12, 24 12, 32 32 S 48 52, 56 32 S 72 12, 80 32 S 96 52, 104 32 S 116 18, 122 26"
        stroke={color}
        strokeWidth={2}
        opacity={0.9}
      />
      <path
        d="M8 32 C 16 52, 24 52, 32 32 S 48 12, 56 32 S 72 52, 80 32 S 96 12, 104 32 S 116 46, 122 38"
        stroke={color}
        strokeWidth={1.2}
        opacity={0.32}
      />
      {[16, 64, 112].map((cx) => (
        <circle key={cx} cx={cx} cy={56} r={3.5} stroke={color} strokeWidth={1.2} opacity={0.55} />
      ))}
    </g>
  );
}

function Song({ color }: { color: string }) {
  return (
    <g>
      {[16, 32, 48].map((y) => (
        <line key={y} x1={8} x2={120} y1={y} y2={y} stroke="rgba(232,236,246,0.08)" />
      ))}
      <rect x={12} y={11} width={44} height={10} rx={2.5} fill={color} opacity={0.8} />
      <rect x={60} y={27} width={28} height={10} rx={2.5} fill={color} opacity={0.45} />
      <rect x={92} y={27} width={24} height={10} rx={2.5} fill={color} opacity={0.8} />
      <rect x={40} y={43} width={56} height={10} rx={2.5} fill={color} opacity={0.6} />
    </g>
  );
}

function Keys({ color }: { color: string }) {
  const whites = [8, 24, 40, 56, 72, 88, 104];
  const blacks = [20, 36, 68, 84, 100];
  return (
    <g>
      {whites.map((x) => (
        <rect
          key={x}
          x={x}
          y={14}
          width={14}
          height={36}
          rx={2}
          fill="rgba(232,236,246,0.06)"
          stroke={color}
          strokeWidth={1}
          opacity={0.8}
        />
      ))}
      {blacks.map((x) => (
        <rect key={x} x={x} y={14} width={9} height={22} rx={2} fill={color} opacity={0.75} />
      ))}
    </g>
  );
}

function Dice({ color }: { color: string }) {
  const pts = [
    [22, 18],
    [58, 14],
    [96, 22],
    [92, 46],
    [50, 48],
    [26, 42],
  ];
  return (
    <g>
      <rect
        x={18}
        y={12}
        width={88}
        height={40}
        rx={7}
        fill="none"
        stroke="rgba(232,236,246,0.14)"
      />
      <polyline
        points={pts.map((p) => p.join(',')).join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={1.2}
        opacity={0.5}
        strokeLinejoin="round"
      />
      {pts.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={i === 1 || i === 4 ? 4 : 2.6}
          fill={color}
          opacity={i === 1 || i === 4 ? 0.95 : 0.6}
        />
      ))}
    </g>
  );
}

function Files({ color }: { color: string }) {
  const rows = [
    { y: 14, w: 64 },
    { y: 27, w: 44 },
    { y: 40, w: 54 },
  ];
  return (
    <g>
      {rows.map((r) => (
        <g key={r.y}>
          <circle cx={14} cy={r.y + 3.5} r={3} fill={color} opacity={0.7} />
          <rect x={24} y={r.y} width={r.w} height={2} rx={1} fill="rgba(232,236,246,0.28)" />
          <rect
            x={24}
            y={r.y + 5}
            width={r.w * 0.55}
            height={2}
            rx={1}
            fill="rgba(232,236,246,0.12)"
          />
        </g>
      ))}
      <path
        d="M104 20 v18 m-6 -6 l6 6 l6 -6"
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.85}
      />
    </g>
  );
}

const GLYPHS: Record<ModuleId, (p: { color: string }) => JSX.Element> = {
  channelRack: Rack,
  pianoRoll: Roll,
  mixer: Mix,
  synth: Wave,
  song: Song,
  keyboard: Keys,
  random: Dice,
  files: Files,
};

export function ModuleGlyph({ id, color }: { id: ModuleId; color: string }) {
  const G = GLYPHS[id];
  return (
    <svg
      viewBox={VIEW}
      className="h-full max-h-[72px] w-full"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden
    >
      <G color={color} />
    </svg>
  );
}
