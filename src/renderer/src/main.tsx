import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are bundled so the app never depends on the network to look right.
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/barlow-condensed/800-italic.css'
import App from './App'
import CrashGuard from './CrashGuard'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashGuard>
      <App />
    </CrashGuard>
  </StrictMode>,
)
