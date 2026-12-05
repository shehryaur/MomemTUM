import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The twin reads data from twin/data/** plus the repo-level
// data/boundary/valparaiso_mainland.geojson, so the dev server and build
// must be allowed to reach outside twin/.
export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: ['..'] },
  },
  build: {
    chunkSizeWarningLimit: 2500,
  },
})
