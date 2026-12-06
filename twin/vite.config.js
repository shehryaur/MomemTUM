import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import cesium from 'vite-plugin-cesium'

// The twin reads data from twin/data/** plus the repo-level
// data/boundary/valparaiso_mainland.geojson, so the dev server and build
// must be allowed to reach outside twin/.
// vite-plugin-cesium copies Cesium's workers and assets into the build,
// so the static site runs without a CDN.
export default defineConfig({
  plugins: [react(), cesium()],
  envDir: process.env.TWIN_ENV_DIR || '.', // lets a worktree use the main checkout's .env.local without copying it
  server: {
    fs: { allow: ['..'] },
  },
  build: {
    chunkSizeWarningLimit: 6000,
  },
})
