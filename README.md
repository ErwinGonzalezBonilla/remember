# REHOMI · Conecta · Guarda · Siempre

App privada para guardar recuerdos con las personas que importan y compartirlos cuando estén listas.

**La idea:** el recuerdo va primero. Guardas una foto, un video, un audio o una nota y etiquetas a la persona con quien lo viviste, aunque no tenga cuenta (por ejemplo, tu bebé). Cada persona tiene su **cofre**. Cuando esa persona crea su cuenta y os conectáis, su cofre se abre.

**Conectar (parte 2):** cada usuario tiene un @usuario. Quien crea su cuenta busca a la otra persona por @usuario o correo exacto y le envía una solicitud diciendo quién es para ella; quien la recibe elige quién es para él, la vincula con una persona de su lista y acepta: su cofre se abre. Desconectar revoca el acceso en los dos sentidos.

**Cápsula del tiempo:** escribes una carta y añades hasta 10 fotos, videos o audios para una persona, eliges el día y la hora, y la sellas. Hasta esa fecha la persona destinataria solo ve una cuenta atrás, quién se la dejó y cuántos archivos hay: el servidor no envía el contenido. Ese día se abre y puede reaccionar y comentar.

**Ideas:** pensamientos, experiencias y enseñanzas que capturas en segundos (una nota de voz o un texto), en el cofre de una persona o solo para ti. Son privadas hasta que decides compartirlas; después puedes convertirlas en un recuerdo o una cápsula.

**Regla de privacidad:** ves un recuerdo si lo creaste tú o si estás etiquetado en él y conectado con quien lo guardó. Ves una idea si la escribiste tú, o si está compartida, es de tu cofre y estáis conectados.

## Estado del proyecto a 31 de diciembre de 2026

**Resumen.** Rehomi es una aplicación web para el móvil, en español e inglés, con su propio servidor. Desde el 18 de octubre de 2026 ha pasado de guardar recuerdos a cubrir el recorrido completo: crear la cuenta, preparar el cofre de una persona, conectar con ella y compartir recuerdos, cápsulas, ideas y chat. El detalle por fechas está en [CHANGELOG.md](CHANGELOG.md).

**Qué tenemos hoy**
- **Cuenta y seguridad**: registro guiado, recuperación con código, verificación en dos pasos y control de sesiones.
- **Personas y cofres**: con o sin cuenta, cofres de menores con invitación y conexión por @usuario, correo o QR.
- **Recuerdos**: fotos, videos, audios y notas, con álbumes, reacciones, comentarios, calendario y mapa.
- **Cápsulas del tiempo, Ideas, Colección y Recomendaciones**.
- **Chat privado** entre dos personas conectadas, con notas de voz.
- **Avisos** en la app, por correo y como notificación en el móvil.

**Lo último (30 de diciembre)**: la app en dos idiomas, peticiones sin duplicados, nueva paleta e icono, y notas de voz más fiables, con un arreglo específico para Safari.

**Comprobado**: pasan las 55 pruebas de la web y las 191 del servidor.

**Pendiente**
- Probar en un iPhone real el último arreglo de las notas de voz; hasta ahora solo se ha simulado en Chrome.
- Revisión legal de términos, privacidad, normas y textos de edad.
- Confirmar con el cliente las edades mínimas y los precios de Premium. Hoy no se puede comprar nada y todo está incluido en Free.
- «Exportar mis datos», que en la app aparece como «Próximamente».
- Antes de un lanzamiento real: lo indicado en [Publicar](#publicar-vercel--railway).

## Tecnologías utilizadas

| Parte | Tecnologías |
|---|---|
| Web | React 19, Vite 6, React Router 7, CSS propio (modo oscuro, tipografías Manrope y Tangerine) |
| Idiomas | i18next y react-i18next en la web; textos propios en JSON en el servidor |
| Fotos, audio, mapa y QR | exifr, MediaRecorder y opus-decoder, Leaflet con OpenStreetMap, qr-scanner y qrcode.react |
| Servidor | Python 3.13, FastAPI, Pydantic 2, SQLAlchemy 2, Uvicorn |
| Base de datos | PostgreSQL (Neon o Railway) en producción; SQLite en local |
| Seguridad | JWT con sesiones en el servidor, bcrypt, TOTP (pyotp), cryptography |
| Archivos | Cloudflare R2 con enlaces firmados; alternativas: Vercel Blob, Cloudinary o disco local |
| Correos y avisos | Resend o SMTP; Web Push (pywebpush) con service worker |
| Publicación | Vercel (web y API) o Vercel (web) + Railway (API) |
| Pruebas | pytest en el servidor y `node --test` en la web |

```
rehomi/
├── backend/            FastAPI
│   ├── app/
│   │   ├── main.py         app, CORS, errores en el idioma de la persona
│   │   ├── config.py       variables de entorno (.env)
│   │   ├── models.py       User, Person, Memory, TimeCapsule, Idea, ChatMessage, CollectionItem…
│   │   ├── schemas.py      validación (Pydantic)
│   │   ├── security.py     bcrypt, JWT, códigos de invitación
│   │   ├── deps.py         usuario actual + reglas de visibilidad de recuerdos e ideas
│   │   ├── storage.py      subida de fotos/video/audio con límites (R2, Vercel Blob, Cloudinary o local)
│   │   ├── i18n/           textos del servidor (es, en)
│   │   └── routers/        auth · me · people · memories · connect · capsules · ideas · chat…
│   ├── scripts/            migrar_a_r2.py y bench.py
│   └── tests/              flujo completo, privacidad, seguridad, audio, idiomas…
└── frontend/           React + Vite
    └── src/
        ├── api/client.js       fetch con token y errores
        ├── audio/              reproductor único y conversión de formatos
        ├── i18n/ · locales/    idiomas y textos por pantalla
        ├── context/AuthContext.jsx
        ├── components/         Logo, Icon, ui (botones, avatar, nav inferior…)
        ├── pages/auth/         Login, Recuperar (código), Restablecer (enlaces antiguos)
        ├── pages/onboarding/   Registro del Manual Maestro (/registro y /bienvenida; orden en flow.js, borrador en draft.js) e invitación al cofre de un menor
        ├── pages/legal/        Términos, Privacidad y Normas (textos provisionales en locales/*/legal.json)
        ├── pages/people/       Tus personas, Añadir/editar persona, Cofre (línea de tiempo)
        ├── pages/chest/        Contenido del cofre: chat, audios, galerías, colección, mapa…
        ├── pages/capsules/     Cápsulas del tiempo
        ├── pages/connect/      Conectar, QR y solicitudes
        ├── pages/settings/     Datos personales, seguridad, plan, permisos y ayuda
        ├── pages/tour/         Guía del cofre
        ├── pages/memories/     Galería con filtros, Nuevo recuerdo (con etiquetas y grabadora), Detalle
        ├── pages/ideas/        Captura rápida, Ideas (por día, con filtros), Detalle, Ideas del cofre
        ├── pages/              Home, Perfil, Calendario (cumpleaños y fechas), Ajustes
        └── styles/app.css      sistema visual (paleta petróleo y coral, modo oscuro)
```

## Puesta en marcha

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # cambia SECRET_KEY
uvicorn app.main:app --reload
```
API en http://localhost:8000 · documentación interactiva en http://localhost:8000/docs

Tests: `pytest -q` (backend) y `npm test` en `frontend` (idiomas, registro, fechas de fotos, audio e idempotencia)

### Frontend
```bash
cd frontend
npm install
npm run dev
```
App en http://localhost:5173 (Vite redirige `/api` y `/uploads` al backend).

> Sin proveedor de correo configurado, los correos (también el código de "¿Olvidaste tu contraseña?") se imprimen en la consola del backend.

## Qué incluye

| Área | Estado |
|---|---|
| Sistema visual | ✅ Azul petróleo `#00777B` y coral `#FC7B61`, logo, Manrope/Tangerine, modo oscuro, mobile-first |
| Cuenta | ✅ Registro en 7 pasos (edad mínima comprobada en el servidor, primer cofre y primera memoria; retoma donde se quedó), login, recuperar contraseña (código de 6 dígitos, 15 min y un solo uso), cambio de contraseña, eliminar cuenta |
| Perfil | ✅ Foto, frase, cumpleaños y familia; el @usuario nace del correo y se cambia aquí |
| Colección y Recomendaciones | ✅ Colección del cofre (Música y dedicatorias, Videos, Aprendizaje, Otros) con vista previa de enlaces en el servidor y reproductor oficial dentro de la app; las canciones de antes se migran solas. Recomendaciones del cofre a partir de reglas (`backend/app/recommendations.py`: añadir o quitar una regla es tocar la lista `RULES`), con Descartar / Ya lo hice |
| Ajustes y seguridad | ✅ Datos personales (apellido, @usuario, cambio de correo con código), cambio de contraseña que cierra las demás sesiones, verificación en dos pasos (TOTP + 8 códigos de recuperación), dispositivos y sesiones, espacio usado (`FREE_STORAGE_GB`, sin bloquear subidas), preguntas diarias, formato de fecha (en `frontend/src/dates.js`), permisos del navegador y centro de ayuda (`frontend/src/locales/*/ayuda.json`) |
| Cofres de menores | ✅ Marca de menor en hijo/a, apertura estimada, invitación de un solo uso (enlace y código) que se puede anular; no se conectan por la vía normal |
| Textos legales | ⚠️ /terminos, /privacidad y /normas con texto provisional ("pendiente de revisión legal") en `frontend/src/locales/*/legal.json`; qué falta por revisar, en `frontend/src/locales/PENDIENTE_REVISION_LEGAL.md` |
| Idiomas | ✅ Español e inglés: app, errores, correos, avisos push y recomendaciones (ver «Idiomas») |
| Inicio | ✅ Tus personas, Pregunta de hoy, Cápsulas del tiempo (avisa si hay una abierta sin ver) y Tus recuerdos. Solicitudes y avisos, en la campana; próximas fechas y "Un día como hoy", en Calendario |
| Personas y cofre | ✅ Personas sin cuenta (bebé, pareja, amigos), su cofre como línea de tiempo por años |
| Recuerdos | ✅ Foto, video, audio (grabado o subido) y nota; etiquetas a 0..n personas; "solo para mí"; galería con filtros |
| Reacciones y comentarios | ✅ |
| Calendario | ✅ Cumpleaños y fechas especiales de tus personas |
| Conectar y abrir el cofre | ✅ @usuario, solicitudes, "¡Tu cofre se ha abierto!" |
| Cápsula del tiempo | ✅ Borrador → sellada (cuenta atrás) → abierta; carta + 10 archivos; reacciones y comentarios al abrirse |
| Ideas | ✅ Captura rápida por voz o texto en el cofre de una persona o "Solo para mí" (sin cofre no se puede compartir), categoría y referencias; privadas por defecto; compartir y dejar de compartir con aviso; convertir en nota, carta, foto, video, audio o cápsula sin perder la idea |
| Chat privado | ✅ Conversación entre dos personas conectadas: texto, archivos y notas de voz. Sin WebSocket: la app pregunta cada pocos segundos mientras está abierto |
| Mapa | ✅ Los recuerdos del cofre con lugar, sobre OpenStreetMap |
| Avisos en el móvil | ✅ Web Push; las claves se crean solas |
| Rehomi Premium | ⚠️ Pantalla y límites preparados (`backend/app/plan.py`), sin compras y con precios provisionales |
| Exportar mis datos | ⏳ Pendiente («Próximamente») |
| Correos reales | ✅ Bienvenida, recuperar contraseña, solicitud de conexión, cofre abierto, cápsula recibida y cápsula abierta (Resend o SMTP) |

## Idiomas

- **App**: `frontend/src/locales/<idioma>/<pantalla>.json`. En el código, `t('capsulas:de', { name })`; con negritas o enlaces dentro, `<Rich k="…" c={[<b />]} />`. Cada ruta de `App.jsx` dice qué archivos usa (`ns="…"`) y se descargan al abrirla.
- **Servidor**: `backend/app/i18n/<idioma>.json`. `tr("clave")` va en el idioma de la petición; `tr("clave", lang_of(persona))` y `msg("clave")`, en el de quien lo recibe.
- **Cambiar un texto**: edita la misma clave en `es` y `en`. Los tests avisan si falta alguna o si queda texto escrito a mano.
- **Añadir un idioma** (p. ej. francés), sin tocar las pantallas:
  1. App: copia `src/locales/es/` a `src/locales/fr/`, tradúcela y añade una línea en `src/i18n/languages.js`.
  2. Servidor: `app/i18n/fr.json`, `"fr"` en `LANGUAGES` (`app/i18n/__init__.py`) y en `Language` (`app/schemas.py`).
- **Legales**: su traducción también está pendiente de revisión (`frontend/src/locales/PENDIENTE_REVISION_LEGAL.md`).

## Decisiones de privacidad y seguridad

- **Privado por defecto:** un recuerdo solo lo ve quien lo creó y, en la parte 2, las personas etiquetadas que se conecten. Si no puedes verlo, la API responde *404* (no revela que existe).
- **Solo puedes etiquetar a personas de tu propia lista.** Borrar a una persona no borra tus recuerdos: solo quita la etiqueta.
- **Login con mensaje genérico** ("Correo o contraseña incorrectos"), así nadie averigua qué correos tienen cuenta.
- **Límites de intentos** (`backend/app/ratelimit.py`, en la base de datos): inicio de sesión por correo e IP, códigos de recuperación, contraseña dentro de Ajustes, invitaciones y búsquedas.
- Contraseñas con **bcrypt**; códigos y permisos de recuperación guardados como hash.
- **Logs sin secretos** (`backend/app/logsafe.py`): tokens, contraseñas, códigos y firmas se ocultan en todo lo que se registra.
- **Vista previa de enlaces sin SSRF** (`backend/app/linkpreview.py`): solo http/https y puertos 80/443; se rechaza cualquier IP que no sea pública (privadas, locales, 169.254.169.254…), también tras cada redirección (máximo 3); la conexión va a la IP ya comprobada (un DNS que cambie no sirve); 3 s en total, como mucho 1 MB y sin cookies. Las miniaturas se guardan como enlace https y se cargan sin referer.
- **Sesiones en el servidor:** cada token lleva su sesión (`user_sessions`) y `get_current_user` comprueba que siga activa en la misma consulta que carga al usuario. Cambiar la contraseña, restablecerla o «Cerrar todas las demás» las invalida al momento.
- **Verificación en dos pasos (TOTP):** el secreto se guarda cifrado con una clave derivada de `SECRET_KEY` (si cambias `SECRET_KEY`, hay que volver a activarla) y no sale del servidor una vez activada; un código no se puede reutilizar; los códigos de recuperación se guardan como hash.
- Multimedia: tipo real comprobado por el contenido (`backend/app/filecheck.py`), límites de tamaño y duración, nombres aleatorios y enlaces firmados que caducan (R2 y disco local). Los archivos antiguos de Vercel Blob son públicos hasta pasarlos a R2 con `backend/scripts/migrar_a_r2.py`.
- **Ideas privadas por defecto:** una idea solo sale del servidor para su autor; para la otra persona, solo si está compartida y estáis conectados (si no, *404*). Solo su autor puede cambiarla.
- Eliminar cuenta borra sus recuerdos, ideas, personas, comentarios y reacciones.
- **Edades en un solo sitio** (`backend/app/config.py`, provisionales hasta que el cliente las confirme): `MIN_ACCOUNT_AGE` (18) para crear una cuenta y `MINOR_ACCESS_AGE` (18) para que un hijo o hija abra su cofre. Se cambian ahí o con variables de entorno; el frontend las lee de `GET /api/auth/config`. En pantalla no se afirma ninguna edad: «los requisitos de edad de su país».
- **Cofre de un menor:** nadie se conecta con él por @usuario, QR o solicitud (el servidor responde *403*); solo con la invitación que prepara su padre o madre, que exige una cuenta propia y sirve una vez. Al aceptarla, el cofre se conecta y deja de ser de menor. Cada padre o madre tiene su propio cofre del menor.
- Las cuentas anteriores al registro nuevo quedan marcadas como terminadas en la migración automática: no ven la bienvenida.

## Publicar (Vercel + Railway)

**Backend en Railway** (carpeta `backend`, arranca con `railway.json`):

| Variable | Valor |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (añade antes el servicio PostgreSQL) |
| `SECRET_KEY` | una clave larga nueva (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `FRONTEND_URL` | la URL de Vercel, p. ej. `https://rehomi-erwin.vercel.app` |
| `CLOUDINARY_URL` | `cloudinary://API_KEY:API_SECRET@CLOUD_NAME` (fotos, videos y audios) |

**Frontend en Vercel** (carpeta `frontend`, preset Vite): variable `VITE_API_URL` = la URL pública de Railway, sin barra final.

Pendiente antes de un lanzamiento real:
- **Alembic** para migraciones (ahora `create_all` + columnas nuevas automáticas).
- **Archivos privados**: en Cloudinary pasar a `type="authenticated"` con URLs firmadas.
- Token de sesión en cookie `httpOnly`.

## Publicar en Vercel (todo en un proyecto)

`vercel.json` en la raíz usa **Vercel Services**: la web (`frontend/`) y la API FastAPI (`backend/`) en el mismo dominio; `/api/*` va al backend y el resto a React.

1. Importa el repo en Vercel con **Root Directory = raíz del repo** (no `frontend`).
2. En el proyecto → **Storage**: crea una base de datos **Neon (Postgres)** y un **Blob** con acceso **Public**, y conéctalos al proyecto (añaden `DATABASE_URL` y las variables de Blob solos).
3. **Settings → Environment Variables**: `SECRET_KEY` (clave larga nueva) y `FRONTEND_URL` (`https://tu-proyecto.vercel.app`).
4. **Correos**: crea una cuenta en [resend.com](https://resend.com), verifica tu dominio y añade `RESEND_API_KEY` y `MAIL_FROM` (p. ej. `REHOMI <hola@tudominio.com>`). Sin dominio verificado, Resend solo deja enviar a tu propio correo. Alternativa: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (Gmail con contraseña de aplicación, Zoho…).
5. **Aviso de cápsulas abiertas**: añade `CRON_SECRET` (una clave larga cualquiera). `vercel.json` ya programa `/api/cron/capsules` una vez al día (09:00 UTC) y Vercel envía ese secreto solo.
6. Redeploy.

**Archivos en Cloudflare R2 (recomendado).** Con `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET`, el móvil sube directamente a R2, los archivos son privados y los límites son 25 MB por foto, 50 por audio y 300 por video. El bucket debe permitir por CORS las subidas (`PUT`) desde la dirección de la web.

Sin R2, en Vercel cada subida admite como máximo 4 MB; las fotos se reducen en el navegador antes de subirse. Los archivos en Blob público tienen URLs largas y aleatorias, pero no están firmadas.
