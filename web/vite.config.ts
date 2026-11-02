import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'isolate-requirement-preview',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] === '/api/requirement-preview/render') {
            response.statusCode = 404;
            response.end();
            return;
          }
          next();
        });
      },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  /**
   * 预先声明全部运行时依赖，避免 dev 期间发现新的懒加载依赖后触发二次预构建。
   * 二次预构建会清理 deps_temp_* 临时目录（数百个文件），在当前环境的批量删除
   * 保护策略下会直接抛错并终止 dev server。
   */
  optimizeDeps: {
    include: [
      '@base-ui/react',
      '@dnd-kit/core',
      '@hookform/resolvers',
      '@tanstack/react-query',
      '@tanstack/react-table',
      '@tanstack/react-virtual',
      '@uiw/react-markdown-preview',
      '@uiw/react-md-editor',
      'class-variance-authority',
      'katex',
      'lucide-react',
      'mermaid',
      'openapi-fetch',
      'react',
      'react-dom',
      'react-dom/client',
      'react-hook-form',
      'react-markdown',
      'react-router',
      'recharts',
      'rehype-katex',
      'rehype-sanitize',
      'remark-gfm',
      'remark-math',
      'zod',
    ],
  },
  server: {
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000' } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
