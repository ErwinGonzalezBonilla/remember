import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Chest } from '../../components/Illustrations'
import Logo from '../../components/Logo'
import { Cta, Head, Info, Points } from './obKit'

/* ---------- 1. Bienvenida ---------- */
export function WelcomeStep({ title, onNext, state }) {
  return (
    <div className="ob-welcome">
      <Logo size={58} tagline={false} />
      <h1 ref={title} tabIndex={-1} className="ob-claim">
        Conserva hoy los momentos que mañana <span className="ob-hand">tendrán significado.</span>
      </h1>
      <p className="muted ob-lead">Un lugar privado para guardar vuestros momentos, historias y enseñanzas, entre dos personas.</p>
      <Chest className="ob-illus" />
      <div className="ob-actions">
        <Cta onClick={onNext}>Comenzar mi historia</Cta>
        <Link to="/login" state={state} className="btn btn-ghost ob-cta">Ya tengo una cuenta</Link>
      </div>
    </div>
  )
}

/* ---------- 3. Un espacio para cuidar su historia (informativa) ---------- */
const KID_POINTS = [
  { icon: 'family', title: 'Tú administras su cofre', text: 'Como padre, madre o tutor, tú acompañas y gestionas sus recuerdos.' },
  { icon: 'lock', title: 'Su acceso llegará más adelante', text: 'Podrá tener acceso independiente cuando cumpla los requisitos de edad y autorización aplicables.' },
  { icon: 'shield', title: 'Recuerdos que cuidan', text: 'Comparte contenido respetuoso y apropiado. No se permite contenido ilegal, abusivo ni que ponga en riesgo a un menor.' },
]
const PAIR_POINTS = [
  { icon: 'users', title: 'Un cofre solo para dos', text: 'Cada vínculo tiene su propio cofre, separado de los demás. No hay cofres de grupo.' },
  { icon: 'lock', title: 'Privado hasta que os conectéis', text: 'Puedes empezar hoy: lo que guardes solo lo ves tú hasta que esa persona cree su cuenta y os conectéis.' },
  { icon: 'shield', title: 'Recuerdos que cuidan', text: 'Comparte contenido respetuoso y apropiado, que la otra persona querría conservar.' },
]

export function SpaceStep({ title, draft, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="shield">Un espacio para cuidar su historia</Head>
      <Points rows={draft.choice === 'hijo' ? KID_POINTS : PAIR_POINTS} />
      <p className="ob-legal">
        Conoce nuestra <Link to="/privacidad">política de privacidad</Link> y nuestras <Link to="/normas">normas de contenido</Link>.
      </p>
      <Cta onClick={onNext}>Continuar</Cta>
    </div>
  )
}

/* ---------- 6. Conoce más de Rehomi (informativa) ---------- */
const BONDS = [
  ['baby', 'Padres e hijos'], ['book', 'Abuelos y nietos'], ['family', 'Hermanos'],
  ['heart', 'Pareja'], ['friends', 'Amigos'], ['more', 'Otros vínculos importantes'],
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
      <Head title={title} icon="heart" sub="Rehomi no se limita a padres e hijos.">Conoce más de Rehomi</Head>
      <p className="ob-text">Puedes crear varios vínculos, y cada uno tendrá su propio cofre privado, seguro y exclusivo entre dos personas.</p>
      <Tiles items={BONDS} />
      <Cta onClick={onNext}>Continuar</Cta>
    </div>
  )
}

/* ---------- 7 y 8. Rehomi Premium: SOLO informativas. No hay compra, ni prueba, ni nada que se active. ---------- */
/** Precios de la maqueta, sin decidir todavía (el manual los deja pendientes). */
const PRICES = [['5,99 $', 'al mes'], ['49,99 $', 'al año']]

const PREMIUM_POINTS = [
  { icon: 'archive', title: 'Más cofres privados', text: 'Conexiones adicionales con las personas importantes de tu vida.' },
  { icon: 'mic', title: 'Notas de voz y cartas', text: 'Más formas de conservar palabras y mensajes con tu propia voz.' },
  { icon: 'video', title: 'Más posibilidades para tus videos', text: 'Más maneras de guardar momentos en movimiento.' },
]
const BENEFITS = [
  ['users', 'Varias conexiones independientes'], ['database', 'Mayor almacenamiento'], ['video', 'Videos más largos'],
  ['mic', 'Notas de voz'], ['hourglass', 'Cápsulas de tiempo avanzadas'], ['mail', 'Cartas y mensajes programados'],
  ['album', 'Recopilaciones automáticas'], ['clock', 'Recuerdos de años anteriores'], ['book', 'Diario de historias y enseñanzas'],
  ['folder', 'Organización avanzada'], ['calendar', 'Calendario ampliado'], ['grid', 'Widgets'],
  ['download', 'Exportación y archivo avanzados'],
]

export function PremiumStep({ title, onNext, onSkip }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="crown" sub="Más formas de conservar y compartir lo que importa.">Rehomi Premium</Head>
      <p className="ob-soon"><span className="set-badge coral">Próximamente</span></p>
      <Points rows={PREMIUM_POINTS} />
      <Cta onClick={onNext}>Ver qué incluirá</Cta>
      <button type="button" className="ob-link" onClick={onSkip}>Ahora no</button>
      <p className="ob-legal">Todavía no se puede contratar. Las funciones y condiciones de Premium pueden cambiar.</p>
    </div>
  )
}

export function BenefitsStep({ title, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="crown" sub="Para conservar una historia más completa.">Lo que preparamos para Premium</Head>
      <div className="ob-prices">
        {PRICES.map(([price, per]) => <span key={per}><strong>{price}</strong> {per}</span>)}
      </div>
      <Info><strong>Precios provisionales</strong>, sujetos a evaluación. Hoy no se cobra nada ni se activa ninguna prueba.</Info>
      <h2 className="ob-h2">Todo lo de Free, más:</h2>
      <Tiles items={BENEFITS} className="is-small" />
      <p className="ob-legal">Todo lo que la app hace hoy está incluido en <strong>Rehomi Free</strong>.</p>
      <Cta onClick={onNext}>Continuar con Rehomi Free</Cta>
    </div>
  )
}
