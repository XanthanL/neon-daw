import { useEffect, useState } from 'react';
import { engine } from '../../audio/engine';

/** 电平更新阈值：低于此值不触发重渲染（静音时零重渲染） */
const LEVEL_EPSILON = 0.004;

/**
 * 轨道实时电平（订阅引擎的单条 RAF 电平总线，~30fps 节流；
 * 不再每个组件各开一条 rAF 循环；LevelMeter 自带 CSS 平滑 + 峰值保持）
 */
export function useTrackLevel(trackId: string): number {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    let alive = true;
    const off = engine.subscribeLevels([trackId], (levels) => {
      if (!alive) return;
      const v = levels[trackId] ?? 0;
      setLevel((prev) => (Math.abs(prev - v) < LEVEL_EPSILON ? prev : v));
    });
    return () => {
      alive = false;
      off();
    };
  }, [trackId]);

  return level;
}
