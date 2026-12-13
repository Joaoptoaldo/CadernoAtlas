import 'bootstrap/dist/css/bootstrap.min.css'

import './styles/variables.css'
import './styles/global.css'
import './styles/bootstrap-theme.css'
import './styles/components.css'
import './styles/layout.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Elemento raiz "#root" não encontrado.')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
