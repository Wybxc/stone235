import { defineConfig } from 'vitest/config'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'
import { marked } from 'marked'

export default defineConfig({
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
    viteSingleFile(),
  ],
  build: { target: 'es2022' },
  test: { include: ['tests/integration/**/*.test.ts', 'signal/*.test.js'] },
})
