import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './generated/profile/theme.css'
import App from './App.tsx'
import { applyTheme, currentTheme } from './lib/theme'

// The blocking startup script set data-theme before paint; now that the stylesheet is in,
// sync the browser chrome colour (theme-color meta) with that theme.
applyTheme(currentTheme())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
