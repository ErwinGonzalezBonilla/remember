import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import UpdateBanner from './components/UpdateBanner'
import { AuthProvider } from './context/AuthContext'
import './styles/app.css'
import { registerServiceWorker } from './push'
import { startLanguage } from './i18n/load'
import { syncVibratePref } from './vibration'

registerServiceWorker()
syncVibratePref()

const show = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
        <UpdateBanner />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)

/** Sin los textos no hay app que enseñar. Aún no se sabe el idioma, así que va en los dos. */
function noTexts() {
  const button = document.createElement('button')
  button.className = 'btn btn-primary'
  button.textContent = 'Reintentar · Try again'
  button.onclick = () => window.location.reload()
  const box = document.createElement('div')
  box.className = 'center-screen'
  box.append(button)
  document.getElementById('root').replaceChildren(box)
}

startLanguage().then(show, noTexts)
