import { defineConfig } from 'vitest/config'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { marked } from 'marked'
import { openingDefines } from './scripts/openings'

export default defineConfig(({ mode }) => ({
  define: openingDefines(),
  assetsInclude: ['**/*.bin', '**/*.int8'],
  resolve: {
    alias:
      mode === 'offline'
        ? [
            {
              find: /^\.\/worker\?worker$/,
              replacement: resolve('src/engine/worker.ts') + '?worker&inline',
            },
          ]
        : [],
  },
  plugins: [
    {
      name: 'stone235-docs',
      transformIndexHtml(html) {
        const markdown = (name: string) =>
          readFileSync('docs/' + name + '.md', 'utf8').replace(/^# .*\n/, '')
        const render = (md: string) => marked.parse(md, { async: false })
        return (
          html
            .replace('{{rules}}', render(markdown('rules').split('\n## ')[0]))
            .replace('{{strategy}}', '<article>' + render(markdown('strategy')) + '</article>') +
          '\n<!--\n' +
          readFileSync('LICENSE', 'utf8') +
          '-->\n'
        )
      },
      handleHotUpdate({ file, server }) {
        if (file.endsWith('.md')) server.ws.send({ type: 'full-reload' })
      },
    },
    mode !== 'offline' && {
      name: 'stone235-preload',
      transformIndexHtml: {
        order: 'pre',
        handler() {
          return [
            '/src/engine/generated/stone235_bg.wasm',
            '/engine/model.int8',
            '/engine/review.int8',
            '/engine/openings.bin',
          ].map((href) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'fetch',
              href,
              crossorigin: 'anonymous',
              ...(href.endsWith('.wasm') ? { type: 'application/wasm' } : {}),
            },
            injectTo: 'head' as const,
          }))
        },
      },
    },
    mode === 'offline' && viteSingleFile(),
  ],
  base: './',
  build: {
    target: 'es2022',
    ...(mode === 'offline' ? { outDir: 'dist-offline' } : { assetsInlineLimit: 0 }),
  },
  test: { include: ['tests/integration/**/*.test.ts', 'signal/*.test.js'] },
}))
