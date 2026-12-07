import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { TOY_TITLE } from './src/toyTitle.ts';

// Toy 版（ADR 0019）：`pnpm build:toy` 出一份发到 B站 Toy 的静态包。和网站版的差别只在这里和 src/edition.ts 的 TOY
function toyEdition(env: Record<string, string>): Plugin {
  if (!env.VITE_SERVER_URL) throw new Error('Toy 版要知道连哪台服务器：设置 VITE_SERVER_URL（如 https://example.com，不带结尾的斜杠）再构建');
  return {
    name: 'toy-edition',
    enforce: 'pre',
    // 决战曲不是自己的曲子，不进 Toy 版的包：整个模块换成空地址，设置里也没有这一项（panels.tsx）
    load: (id) => (id.includes('/easter/') ? 'export default ""' : null),
    transformIndexHtml: (html) => ({
      html: html.replace(/<title>.*<\/title>/, `<title>${TOY_TITLE}</title>`),
      // 平台的 SDK：页面里的 window.toy
      tags: [{ tag: 'script', attrs: { src: 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js' }, injectTo: 'head' }],
    }),
  };
}

export default defineConfig(({ mode }) => ({
  // Toy 版的页面在 /toy/<slug>/ 这样的子路径下，资源只能用相对路径
  base: mode === 'toy' ? './' : '/',
  plugins: [react(), ...(mode === 'toy' ? [toyEdition(loadEnv(mode, process.cwd()))] : [])],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: false },
      '/socket.io': {
        target: 'http://localhost:8787',
        ws: true,
      },
    },
  },
}));
