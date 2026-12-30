import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import AuthLayout from './AuthLayout'
import NewPasswordForm from './NewPasswordForm'
import { t } from '../../i18n/index.js'

/** /restablecer/:token — los enlaces ANTIGUOS del correo (ahora se envía un código: ver ForgotPassword). Valen hasta que caduquen. */
export default function ResetPassword() {
  const { token } = useParams()
  const { resetPassword } = useAuth()
  const navigate = useNavigate()

  async function save(password) {
    const step = await resetPassword(token, password)
    if (step?.challenge) navigate('/login', { replace: true, state: { challenge: step.challenge, reset: true } })
    else navigate('/', { replace: true })
  }

  return (
    <AuthLayout title={t('acceso:crea-una-nueva-contrasena')} onBack={() => navigate('/login', { replace: true })}
      footer={<Link to="/login" replace>{t('acceso:volver-al-inicio-de-sesion')}</Link>}>
      <NewPasswordForm onSave={save} />
    </AuthLayout>
  )
}
