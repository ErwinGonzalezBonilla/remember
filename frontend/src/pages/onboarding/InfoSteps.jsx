import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Chest } from '../../components/Illustrations'
import Rich from '../../i18n/Rich'
import LanguageSelect from '../../components/LanguageSelect'
import Logo from '../../components/Logo'
import { Cta, Head, Info, Points } from './obKit'
import { PLANS, benefits } from '../settings/premiumPlan'
import { t } from '../../i18n/index.js'

/* ---------- 1. Bienvenida ---------- */
export function WelcomeStep({ title, onNext, state }) {
  return (
    <div className="ob-welcome">
      <div className="ob-lang"><Icon name="globe" size={18} /><LanguageSelect aria-label={t('comun:idioma-de-la-app')} /></div>
      <Logo size={58} tagline={false} />
      <h1 ref={title} tabIndex={-1} className="ob-claim">
        {t('registro:conserva-hoy-los-momentos-que-manana')} <span className="ob-hand">{t('registro:tendran-significado')}</span>
      </h1>
      <p className="muted ob-lead">{t('registro:un-lugar-privado-para-guardar-vuestros')}</p>
      <Chest className="ob-illus" />
      <div className="ob-actions">
        <Cta onClick={onNext}>{t('registro:comenzar-mi-historia')}</Cta>
        <Link to="/login" state={state} className="btn btn-ghost ob-cta">{t('registro:ya-tengo-una-cuenta')}</Link>
      </div>
    </div>
  )
}

/* ---------- 3. Un espacio para cuidar su historia (informativa) ---------- */
const KID_POINTS = [
  { icon: 'family', get title() { return t('registro:tu-administras-su-cofre') }, get text() { return t('registro:como-padre-madre-o-tutor-tu-acompanas') } },
  { icon: 'lock', get title() { return t('registro:su-acceso-llegara-mas-adelante') }, get text() { return t('registro:podra-tener-acceso-independiente') } },
  { icon: 'shield', get title() { return t('registro:recuerdos-que-cuidan') }, get text() { return t('registro:comparte-contenido-respetuoso-y') } },
]
const PAIR_POINTS = [
  { icon: 'users', get title() { return t('registro:un-cofre-solo-para-dos') }, get text() { return t('registro:cada-vinculo-tiene-su-propio-cofre') } },
  { icon: 'lock', get title() { return t('registro:privado-hasta-que-os-conecteis') }, get text() { return t('registro:puedes-empezar-hoy-lo-que-guardes-solo') } },
  { icon: 'shield', get title() { return t('registro:recuerdos-que-cuidan') }, get text() { return t('registro:comparte-contenido-respetuoso-y-2') } },
]

export function SpaceStep({ title, draft, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="shield">{t('registro:un-espacio-para-cuidar-su-historia')}</Head>
      <Points rows={draft.choice === 'hijo' ? KID_POINTS : PAIR_POINTS} />
      <p className="ob-legal">
        <Rich k="registro:conoce-nuestra-politica-de-privacidad" c={[<Link to="/privacidad" />, <Link to="/normas" />]} />
      </p>
      <Cta onClick={onNext}>{t('registro:continuar')}</Cta>
    </div>
  )
}

/* ---------- 6. Conoce más de Rehomi (informativa) ---------- */
const bonds = () => [
  ['baby', t('registro:padres-e-hijos')], ['book', t('registro:abuelos-y-nietos')], ['family', t('registro:hermanos')],
  ['heart', t('registro:pareja')], ['friends', t('registro:amigos')], ['more', t('registro:otros-vinculos-importantes')],
]

function Tiles({ items, className = '' }) {
  return (
    <ul className={`ob-tiles ${className}`}>
      {items.map(([icon, label]) => <li key={label}><Icon name={icon} size={26} stroke={1.8} /><span>{label}</span></li>)}
    </ul>
  )
}

export function AboutStep({ title, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="heart" sub={t('registro:rehomi-no-se-limita-a-padres-e-hijos')}>{t('registro:conoce-mas-de-rehomi')}</Head>
      <p className="ob-text">{t('registro:puedes-crear-varios-vinculos-y-cada')}</p>
      <Tiles items={bonds()} />
      <Cta onClick={onNext}>{t('registro:continuar')}</Cta>
    </div>
  )
}

/* ---------- 7 y 8. Rehomi Premium: SOLO informativas. No hay compra, ni prueba, ni nada que se active. ---------- */
const PREMIUM_POINTS = [
  { icon: 'archive', get title() { return t('registro:mas-cofres-privados') }, get text() { return t('registro:conexiones-adicionales-con-las') } },
  { icon: 'mic', get title() { return t('registro:notas-de-voz-y-cartas') }, get text() { return t('registro:mas-formas-de-conservar-palabras-y') } },
  { icon: 'video', get title() { return t('registro:mas-posibilidades-para-tus-videos') }, get text() { return t('registro:mas-maneras-de-guardar-momentos-en') } },
]
export function PremiumStep({ title, onNext, onSkip }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="crown" sub={t('registro:mas-formas-de-conservar-y-compartir-lo')}>Rehomi Premium</Head>
      <p className="ob-soon"><span className="set-badge coral">{t('registro:proximamente')}</span></p>
      <Points rows={PREMIUM_POINTS} />
      <Cta onClick={onNext}>{t('registro:ver-que-incluira')}</Cta>
      <button type="button" className="ob-link" onClick={onSkip}>{t('registro:ahora-no')}</button>
      <p className="ob-legal">{t('registro:todavia-no-se-puede-contratar-las')}</p>
    </div>
  )
}

export function BenefitsStep({ title, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="crown" sub={t('registro:para-conservar-una-historia-mas')}>{t('registro:lo-que-preparamos-para-premium')}</Head>
      <div className="ob-prices">
        {PLANS.map((p) => <span key={p.id}><Rich k={p.sentence} v={{ price: p.price }} c={[<strong />]} /></span>)}
      </div>
      <Info><Rich k="registro:precios-provisionales-sujetos-a" c={[<strong />]} /></Info>
      <h2 className="ob-h2">{t('registro:todo-lo-de-free-mas')}</h2>
      <Tiles items={benefits()} className="is-small" />
      <p className="ob-legal"><Rich k="registro:todo-lo-que-la-app-hace-hoy-esta" c={[<strong />]} /></p>
      <Cta onClick={onNext}>{t('registro:continuar-con-rehomi-free')}</Cta>
    </div>
  )
}
