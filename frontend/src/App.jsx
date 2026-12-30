import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { Splash } from './components/Logo'
import { AppShell, Spinner } from './components/ui'
import { useAuth } from './context/AuthContext'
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

function Private({ children, onboarding = false }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Splash />
  // Si llega desde un enlace de invitación sin sesión, vuelve ahí tras entrar.
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  // Registro a medias (la cuenta ya existe): primero se termina. Las cuentas anteriores nunca pasan por aquí.
  if (!onboarding && user.onboarding_done === false) return <Navigate to="/bienvenida" replace />
  return children
}

function PublicOnly({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Splash />
  if (!user) return children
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
  return (
    <>
    <Routes>
      <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
      <Route path="/registro" element={<PublicOnly><Onboarding /></PublicOnly>} />
      <Route path="/invitacion/:code" element={<InvitePage />} />
      <Route path="/terminos" element={<LegalPage doc="terminos" />} />
      <Route path="/privacidad" element={<LegalPage doc="privacidad" />} />
      <Route path="/normas" element={<LegalPage doc="normas" />} />
      <Route path="/recuperar" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
      <Route path="/restablecer/:token" element={<ResetPassword />} />

      <Route path="/" element={<Private><Home /></Private>} />
      <Route path="/calendario" element={<Private><CalendarPage /></Private>} />
      <Route path="/ajustes" element={<Private><Settings /></Private>} />
      <Route path="/ajustes/datos" element={<Private><PersonalData /></Private>} />
      <Route path="/ajustes/seguridad" element={<Private>{lazyPage(<AccountSecurity />)}</Private>} />
      <Route path="/ajustes/plan" element={<Private><PlanStorage /></Private>} />
      <Route path="/ajustes/premium" element={<Private><Premium /></Private>} />
      <Route path="/ajustes/permisos" element={<Private><Permissions /></Private>} />
      <Route path="/ajustes/ayuda" element={<Private><HelpCenter /></Private>} />
      <Route path="/ajustes/guia" element={<Private><TourPicker /></Private>} />
      <Route path="/perfil" element={<Private><Profile /></Private>} />
      <Route path="/avisos" element={<Private><Notifications /></Private>} />
      <Route path="/bienvenida" element={<Private onboarding><Onboarding /></Private>} />

      <Route path="/personas" element={<Private><PeopleList /></Private>} />
      <Route path="/personas/nueva" element={<Private><PersonForm /></Private>} />
      <Route path="/personas/:id" element={<Private><PersonChest /></Private>} />
      <Route path="/personas/:id/perfil" element={<Private><PersonProfile /></Private>} />
      <Route path="/personas/:id/editar" element={<Private><PersonForm /></Private>} />
      <Route path="/personas/:id/recuerdos" element={<Private><ChestMemories /></Private>} />
      <Route path="/personas/:id/fotos" element={<Private><ChestGallery key="photo" kind="photo" /></Private>} />
      <Route path="/personas/:id/videos" element={<Private><ChestGallery key="video" kind="video" /></Private>} />
      <Route path="/personas/:id/audios" element={<Private><ChestAudios /></Private>} />
      <Route path="/personas/:id/notas" element={<Private>{lazyPage(<ChestNotes />)}</Private>} />
      <Route path="/personas/:id/capsulas" element={<Private><ChestCapsules /></Private>} />
      <Route path="/personas/:id/calendario" element={<Private><ChestCalendar /></Private>} />
      <Route path="/personas/:id/coleccion" element={<Private>{lazyPage(<CollectionPage />)}</Private>} />
      <Route path="/personas/:id/canciones" element={<OldSongs />} />
      <Route path="/personas/:id/recomendaciones" element={<Private>{lazyPage(<RecommendationsPage />)}</Private>} />
      <Route path="/personas/:id/chat" element={<Private>{lazyPage(<ChatPage />)}</Private>} />
      <Route path="/personas/:id/ideas" element={<Private>{lazyPage(<ChestIdeas />)}</Private>} />
      <Route path="/personas/:id/mapa" element={<Private>{lazyPage(<MapPage />)}</Private>} />

      <Route path="/c/:username" element={<Private><QrLink /></Private>} />
      <Route path="/conectar" element={<Private>{lazyPage(<ConnectPage />)}</Private>} />
      <Route path="/conectar/solicitud/:id" element={<Private><RequestReview /></Private>} />
      <Route path="/cofre-abierto/:id" element={<Private><ChestOpened /></Private>} />

      <Route path="/recuerdos" element={<Private><MemoriesGallery /></Private>} />
      <Route path="/recuerdos/nuevo" element={<Private><NewMemory /></Private>} />
      <Route path="/recuerdo/:id" element={<Private><MemoryDetail /></Private>} />

      <Route path="/ideas" element={<Private>{lazyPage(<IdeasPage />)}</Private>} />
      <Route path="/idea/:id" element={<Private>{lazyPage(<IdeaDetail />)}</Private>} />

      <Route path="/capsulas" element={<Private><CapsulesPage /></Private>} />
      <Route path="/capsulas/nueva" element={<Private><CapsuleForm /></Private>} />
      <Route path="/capsulas/:id/editar" element={<Private><CapsuleForm key="edit" /></Private>} />
      <Route path="/capsula/:id" element={<Private><CapsuleDetail /></Private>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <ChestTour />
    </>
  )
}
