import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json'
import { cspMetaTag } from './vite-plugins/csp'
import { deploymentHead } from './vite-plugins/deployment'

// https://vite.dev/config/
export default defineConfig({
  publicDir: 'src/generated/profile/public',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [react(), tailwindcss(), deploymentHead(), cspMetaTag()],
})
