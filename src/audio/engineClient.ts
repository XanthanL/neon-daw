/**
 * 引擎懒加载入口
 * Tone.js（约 200KB+ gzip）单独分块，首屏不加载：首次用户交互 / 空闲预取时才 import('./engine')。
 * 所有首屏组件（App / TopBar）通过 getEngine() 拿单例，懒加载模块可继续直接 import { engine }。
 */
import type { AudioEngine } from './engine';

let enginePromise: Promise<AudioEngine> | null = null;
let resolved: AudioEngine | null = null;
const readyWaiters = new Set<(engine: AudioEngine) => void>();

/** 懒加载音频引擎并完成一次性 init（幂等） */
export function getEngine(): Promise<AudioEngine> {
  if (!enginePromise) {
    enginePromise = import('./engine').then(({ engine }) => {
      engine.init();
      resolved = engine;
      for (const cb of readyWaiters) cb(engine);
      readyWaiters.clear();
      return engine;
    });
  }
  return enginePromise;
}

/**
 * 引擎就绪后回调（已就绪则立即同步回调）。不会主动触发加载：
 * 首屏组件（如电平表）用它在用户首次交互拉起引擎后再开始订阅。返回取消函数。
 */
export function onEngineReady(cb: (engine: AudioEngine) => void): () => void {
  if (resolved) {
    cb(resolved);
    return () => {};
  }
  readyWaiters.add(cb);
  return () => {
    readyWaiters.delete(cb);
  };
}
