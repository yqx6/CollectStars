import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ command }) => ({
  // 线上部署在 /star/ 子路径下，构建时资源路径需带 /star/ 前缀；本地 dev 仍用根路径
  base: command === 'build' ? '/star/' : '/',
  plugins: [vue()],
  server: {
    port: 3457,
    proxy: {
      '/api': 'http://localhost:3000'
    }
  }
}))
