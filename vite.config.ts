import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { version } from './package.json'

const requiredProductionEnv = [
  'VITE_API_URL',
  'VITE_GOOGLE_CLIENT_ID',
  'VITE_BUSINESS_LEGAL_NAME',
  'VITE_BUSINESS_ADDRESS',
  'VITE_SUPPORT_EMAIL',
  'VITE_SUPPORT_PHONE',
  'VITE_BUSINESS_GSTIN',
  'VITE_GRIEVANCE_OFFICER_NAME',
  'VITE_GRIEVANCE_OFFICER_EMAIL',
  'VITE_GRIEVANCE_OFFICER_PHONE',
]

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (mode === 'production') {
    const missing = requiredProductionEnv.filter((key) => !env[key]?.trim())
    if (missing.length > 0) {
      throw new Error(`Missing required production environment variables: ${missing.join(', ')}`)
    }
  }
  return {
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [react()],
    server: { port: 3000, proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true } } },
  }
})
