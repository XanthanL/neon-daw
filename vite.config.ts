import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  // 相对基路径：产物可部署在 GitHub Pages 的 /<仓库名>/ 子路径下，无需写死仓库名
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // 首屏只带 react / motion / 图标 / 状态；
        // Tone.js 由 engineClient 首交互动态 import，八个模块由 ModuleWorkspace 懒加载
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules[\\/]tone[\\/]/.test(id)) return 'tone';
          if (/node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) {
            return 'motion';
          }
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (/node_modules[\\/]lucide-react[\\/]/.test(id)) return 'icons';
          if (/node_modules[\\/]zustand[\\/]/.test(id)) return 'state';
          return 'vendor';
        },
      },
    },
  },
});
