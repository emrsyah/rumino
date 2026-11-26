/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
  ssr: {
    // Server-only AI packages spawn local CLIs; keep them out of the client and out of SSR bundling.
    external: ['@tanstack/ai-claude-code', '@tanstack/ai-codex', '@tanstack/ai-sandbox', '@tanstack/ai-sandbox-local-process', '@modelcontextprotocol/sdk'],
  },
  test: {
    include: ['src/**/*.test.ts'],
    // Tests run on the fictional dataset: ignore any Sectors key saved from the web UI or set in env.
    env: { RUMINO_SETTINGS_FILE: '.rumino/test-settings-none.json', SECTORS_API_KEY: '' },
  },
})
