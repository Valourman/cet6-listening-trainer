import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/layout'
import { initThemeSync } from './lib/theme'
import { initTitleBarOverlaySync } from './lib/titlebar-overlay'
import { initTypographySync } from './lib/typography'
import './styles/index.css'

initThemeSync()
initTypographySync()
initTitleBarOverlaySync()

const container = document.getElementById('root')
if (!container) throw new Error('#root 容器缺失')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary isRoot>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
