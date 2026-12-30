import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { Splash } from './components/Logo'
import { AppShell, Spinner } from './components/ui'
import { useAuth } from './context/AuthContext'
import Texts from './i18n/Texts'
import { useLanguage } from './i18n/load'
import CalendarPage from './pages/CalendarPage'
import Home from './pages/Home'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import Notifications from './pages/Notifications'
import ForgotPassword from './pages/auth/ForgotPassword'
import Login from './pages/auth/Login'
import ResetPassword from './pages/auth/ResetPassword'
import MemoriesGallery from './pages/memories/MemoriesGallery'
import MemoryDetail from './pages/memories/MemoryDetail'
import NewMemory from './pages/memories/NewMemory'
import CapsuleDetail from './pages/capsules/CapsuleDetail'
import { ChestCalendar, ChestCapsules, ChestMemories } from './pages/chest/ChestPages'
import { ChestAudios, ChestGallery } from './pages/chest/ChestMedia'
import CapsuleForm from './pages/capsules/CapsuleForm'
import CapsulesPage from './pages/capsules/CapsulesPage'
import ChestOpened from './pages/connect/ChestOpened'
import RequestReview from './pages/connect/RequestReview'
import PeopleList from './pages/people/PeopleList'
import PersonChest from './pages/people/PersonChest'
import PersonForm from './pages/people/PersonForm'
import PersonProfile from './pages/people/PersonProfile'
import Onboarding from './pages/onboarding/Onboarding'
import InvitePage from './pages/onboarding/InvitePage'
import LegalPage from './pages/legal/LegalPage'
import PersonalData from './pages/settings/PersonalData'
import PlanStorage from './pages/settings/PlanStorage'
import Premium from './pages/settings/Premium'
import Permissions from './pages/settings/Permissions'
import HelpCenter from './pages/settings/HelpCenter'
import TourPicker from './pages/tour/TourPicker'
import ChestTour from './pages/tour/ChestTour'

// El mapa (Leaflet), el chat, la colección y las recomendaciones se descargan solo al abrirlos
const MapPage = lazy(() => import('./pages/chest/MapPage'))
const ChatPage = lazy(() => import('./pages/chest/ChatPage'))
const CollectionPage = lazy(() => import('./pages/chest/CollectionPage'))
const RecommendationsPage = lazy(() => import('./pages/chest/RecommendationsPage'))
const ChestNotes = lazy(() => import('./pages/chest/ChestNotes').then((m) => ({ default: m.ChestNotes })))
// Las ideas también (la captura rápida del inicio sí va en la app)
const IdeasPage = lazy(() => import('./pages/ideas/IdeasPage'))
const ChestIdeas = lazy(() => import('./pages/ideas/IdeasPage').then((m) => ({ default: m.ChestIdeas })))
const IdeaDetail = lazy(() => import('./pages/ideas/IdeaDetail'))
const ConnectPage = lazy(() => import('./pages/connect/ConnectPage'))   // lleva el lector y el generador de QR
const AccountSecurity = lazy(() => import('./pages/settings/AccountSecurity'))   // lleva el generador de QR (dos pasos)
const lazyPage = (el) => <Suspense fallback={<AppShell><Spinner /></AppShell>}>{el}</Suspense>

/** `ns`: los archivos de textos (src/locales) que usa la pantalla; npm test comprueba que no falta ninguno. */
function Private({ ns, children, onboarding = false }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Splash />
  // Si llega desde un enlace de invitación sin sesión, vuelve ahí tras entrar.
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  // Registro a medias (la cuenta ya existe): primero se termina. Las cuentas anteriores nunca pasan por aquí.
  if (!onboarding && user.onboarding_done === false) return <Navigate to="/bienvenida" replace />
  return ns ? <Texts ns={ns} fallback={<Splash />}>{children}</Texts> : children
}

function PublicOnly({ ns, children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Splash />
  if (!user) return <Texts ns={ns} fallback={<Splash />}>{children}</Texts>
  if (user.onboarding_done === false) return <Navigate to="/bienvenida" replace />
  return <Navigate to={location.state?.from || '/'} replace />
}

/** Enlace del código QR: /c/<usuario> abre en Conectar la hoja para enviarle la solicitud. */
/** Las Canciones ahora son la Colección: los enlaces y avisos antiguos siguen funcionando. */
function OldSongs() {
  const { id } = useParams()
  return <Navigate to={`/personas/${id}/coleccion`} replace />
}

function QrLink() {
  const { username } = useParams()
  return <Navigate to={`/conectar?u=${encodeURIComponent(username)}`} replace />
}

export default function App() {
  useLanguage()   // al cambiar de idioma se repinta todo, sin perder lo que haya a medias
  return (
    <>
    <Routes>
      <Route path="/login" element={<PublicOnly ns="acceso"><Login /></PublicOnly>} />
      <Route path="/registro" element={<PublicOnly ns="registro acceso ajustes premium recuerdos"><Onboarding /></PublicOnly>} />
      <Route path="/invitacion/:code" element={<Texts ns="registro" fallback={<Splash />}><InvitePage /></Texts>} />
      <Route path="/terminos" element={<Texts ns="legal" fallback={<Splash />}><LegalPage doc="terminos" /></Texts>} />
      <Route path="/privacidad" element={<Texts ns="legal" fallback={<Splash />}><LegalPage doc="privacidad" /></Texts>} />
      <Route path="/normas" element={<Texts ns="legal" fallback={<Splash />}><LegalPage doc="normas" /></Texts>} />
      <Route path="/recuperar" element={<PublicOnly ns="acceso"><ForgotPassword /></PublicOnly>} />
      <Route path="/restablecer/:token" element={<Texts ns="acceso" fallback={<Splash />}><ResetPassword /></Texts>} />

      <Route path="/" element={<Private ns="inicio capsulas ideas preguntas recuerdos"><Home /></Private>} />
      <Route path="/calendario" element={<Private ns="calendario capsulas recuerdos"><CalendarPage /></Private>} />
      <Route path="/ajustes" element={<Private ns="ajustes avisos ayuda"><Settings /></Private>} />
      <Route path="/ajustes/datos" element={<Private ns="ajustes recuerdos"><PersonalData /></Private>} />
      <Route path="/ajustes/seguridad" element={<Private ns="ajustes acceso recuerdos">{lazyPage(<AccountSecurity />)}</Private>} />
      <Route path="/ajustes/plan" element={<Private ns="ajustes"><PlanStorage /></Private>} />
      <Route path="/ajustes/premium" element={<Private ns="premium"><Premium /></Private>} />
      <Route path="/ajustes/permisos" element={<Private ns="ajustes"><Permissions /></Private>} />
      <Route path="/ajustes/ayuda" element={<Private ns="ayuda"><HelpCenter /></Private>} />
      <Route path="/ajustes/guia" element={<Private ns="guia cofre"><TourPicker /></Private>} />
      <Route path="/perfil" element={<Private ns="ajustes"><Profile /></Private>} />
      <Route path="/avisos" element={<Private ns="avisos"><Notifications /></Private>} />
      <Route path="/bienvenida" element={<Private ns="registro acceso ajustes premium recuerdos" onboarding><Onboarding /></Private>} />

      <Route path="/personas" element={<Private ns="cofre avisos"><PeopleList /></Private>} />
      <Route path="/personas/nueva" element={<Private ns="cofre"><PersonForm /></Private>} />
      <Route path="/personas/:id" element={<Private ns="cofre ideas recuerdos"><PersonChest /></Private>} />
      <Route path="/personas/:id/perfil" element={<Private ns="cofre"><PersonProfile /></Private>} />
      <Route path="/personas/:id/editar" element={<Private ns="cofre"><PersonForm /></Private>} />
      <Route path="/personas/:id/recuerdos" element={<Private ns="cofre calendario capsulas recuerdos"><ChestMemories /></Private>} />
      <Route path="/personas/:id/fotos" element={<Private ns="cofre calendario capsulas recuerdos"><ChestGallery key="photo" kind="photo" /></Private>} />
      <Route path="/personas/:id/videos" element={<Private ns="cofre calendario capsulas recuerdos"><ChestGallery key="video" kind="video" /></Private>} />
      <Route path="/personas/:id/audios" element={<Private ns="cofre calendario capsulas recuerdos"><ChestAudios /></Private>} />
      <Route path="/personas/:id/notas" element={<Private ns="cofre calendario capsulas recuerdos">{lazyPage(<ChestNotes />)}</Private>} />
      <Route path="/personas/:id/capsulas" element={<Private ns="cofre calendario capsulas recuerdos"><ChestCapsules /></Private>} />
      <Route path="/personas/:id/calendario" element={<Private ns="cofre calendario capsulas recuerdos"><ChestCalendar /></Private>} />
      <Route path="/personas/:id/coleccion" element={<Private ns="coleccion cofre calendario capsulas recuerdos">{lazyPage(<CollectionPage />)}</Private>} />
      <Route path="/personas/:id/canciones" element={<OldSongs />} />
      <Route path="/personas/:id/recomendaciones" element={<Private ns="recomendaciones cofre calendario capsulas ideas recuerdos">{lazyPage(<RecommendationsPage />)}</Private>} />
      <Route path="/personas/:id/chat" element={<Private ns="chat cofre calendario capsulas ideas recuerdos">{lazyPage(<ChatPage />)}</Private>} />
      <Route path="/personas/:id/ideas" element={<Private ns="ideas preguntas cofre calendario capsulas recuerdos">{lazyPage(<ChestIdeas />)}</Private>} />
      <Route path="/personas/:id/mapa" element={<Private ns="cofre calendario capsulas recuerdos">{lazyPage(<MapPage />)}</Private>} />

      <Route path="/c/:username" element={<Private><QrLink /></Private>} />
      <Route path="/conectar" element={<Private ns="conectar">{lazyPage(<ConnectPage />)}</Private>} />
      <Route path="/conectar/solicitud/:id" element={<Private ns="conectar"><RequestReview /></Private>} />
      <Route path="/cofre-abierto/:id" element={<Private ns="conectar recuerdos"><ChestOpened /></Private>} />

      <Route path="/recuerdos" element={<Private ns="recuerdos"><MemoriesGallery /></Private>} />
      <Route path="/recuerdos/nuevo" element={<Private ns="recuerdos ideas"><NewMemory /></Private>} />
      <Route path="/recuerdo/:id" element={<Private ns="recuerdos avisos"><MemoryDetail /></Private>} />

      <Route path="/ideas" element={<Private ns="ideas preguntas cofre calendario capsulas recuerdos">{lazyPage(<IdeasPage />)}</Private>} />
      <Route path="/idea/:id" element={<Private ns="ideas avisos recuerdos">{lazyPage(<IdeaDetail />)}</Private>} />

      <Route path="/capsulas" element={<Private ns="capsulas cofre"><CapsulesPage /></Private>} />
      <Route path="/capsulas/nueva" element={<Private ns="capsulas ideas recuerdos"><CapsuleForm /></Private>} />
      <Route path="/capsulas/:id/editar" element={<Private ns="capsulas ideas recuerdos"><CapsuleForm key="edit" /></Private>} />
      <Route path="/capsula/:id" element={<Private ns="capsulas recuerdos"><CapsuleDetail /></Private>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <Texts ns="guia cofre recuerdos"><ChestTour /></Texts>
    </>
  )
}
