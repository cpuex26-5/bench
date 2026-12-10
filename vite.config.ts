import { defineConfig } from 'vitest/config';

// GitHub Pages のプロジェクトサイト（/bench/）でも手元でも動くよう、相対パスで出力する
export default defineConfig({
  base: './',
  test: { include: ['test/**/*.test.ts'] },
});
