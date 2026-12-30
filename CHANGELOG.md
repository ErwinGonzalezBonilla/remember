# Rehomi · Registro de cambios

## 30 de diciembre de 2026

### Notas de voz en iPhone (Safari)
- Las grabaciones WebM y Ogg (Chrome, Android, WhatsApp) **se convierten siempre** en Safari: según la versión dice que sabe abrirlas y luego no suenan, sin dar error.
- Si un audio no avanza en 10 segundos o termina sin haber sonado, se trata como un fallo: enlace nuevo y, si no, conversión.
- Si el audio ya había fallado al precargarse, el primer toque vuelve a servir. En Safari ya no se salta al final para calcular la duración.
- El enlace «Descargar» del reproductor sale también en inglés.

### Rehomi en inglés y español
- **Toda la app en los dos idiomas**: pantallas, preguntas de «Idea para hoy», preguntas por relación, Centro de ayuda, categorías, relaciones, hitos y textos legales provisionales. Los textos están en `frontend/src/locales/<idioma>/`, un archivo por pantalla, y se descargan por partes y solo en el idioma elegido.
- **Elegir el idioma**: la primera vez, el del móvil (inglés si no es español); se cambia arriba en la bienvenida o en Ajustes → Preferencias → Idioma. Se aplica al momento, sin recargar, y se guarda en el móvil y en la cuenta (columna nueva `users.language`, se crea sola al arrancar). Al entrar en otro móvil manda el de la cuenta.
- **Fechas y números** en el idioma elegido, con el formato de fecha de cada persona.
- **Servidor** (`backend/app/i18n/`): los errores salen en el idioma de quien usa la app; los correos y las notificaciones push, en el de quien los recibe. Las cuentas anteriores reciben los correos en español hasta que vuelven a abrir la app.
- **Los datos no cambian**: relaciones, categorías e hitos se guardan como siempre y se enseñan traducidos. Lo que escribe cada persona no se traduce.
- **Control de calidad**: los tests fallan si falta una clave o un valor en algún idioma, si una pantalla no pide sus textos o si queda texto escrito a mano. Los textos legales están marcados en `frontend/src/locales/PENDIENTE_REVISION_LEGAL.md`.
- Dependencias nuevas: `i18next` y `react-i18next` (y `@babel/parser` y `@babel/traverse`, solo para los tests).

### Notas de voz, fecha de las fotos, peticiones sin duplicados e icono nuevo
- **Notas de voz que no se oían, o solo una vez**. Había varias causas: Chrome y Android grababan en WebM/Opus, que no todos los iPhone abren; los enlaces caducan y la app no pedía otro; los fallos se ocultaban y en las cápsulas dejaban el botón inutilizado; y con las grabaciones de Chrome, la cápsula saltaba al final en la primera escucha. Ahora:
  - se graba en **MP4/AAC** donde el navegador puede (iPhone y Chrome actuales);
  - si un audio falla, se pide un enlace nuevo; si el navegador no abre el formato, **se convierte en el propio móvil** (también las grabaciones antiguas y los `.opus` de WhatsApp); si nada sirve, lo dice y se puede reintentar;
  - hay un solo reproductor para chat, recuerdos, Audios, ideas, cápsulas y registro (`src/audio`): suena uno a la vez, y el que se pausa sigue por donde iba.
- **Fecha de las fotos y videos**: Nuevo recuerdo y el primer recuerdo del registro se rellenan con la fecha original (la más antigua si hay varias). No se cambia si la has puesto a mano o vienes de un día del calendario.
- **Ubicación**: las fotos y los videos MP4/MOV se suben sin las coordenadas GPS.
- **Sin duplicados** (`Idempotency-Key`): repetir en 24 horas una petición que crea algo devuelve la respuesta original. La app reintenta sola los cortes de red con la misma clave. Tabla nueva `idempotency_keys` (se crea sola al arrancar).
- **Icono nuevo** con la R grande sobre `#00777B`; los enlaces llevan `?v=20261230` para saltarse la caché.
- Fotos HEIC sin tipo de archivo (Chrome en Windows): ya no se descartan al elegirlas.
- Servidor: `POST /api/uploads/audio`, que lee un audio de R2 cuando el navegador no puede hacerlo directamente. Dependencias nuevas: `exifr` y `opus-decoder` (solo se cargan cuando hacen falta).

### Nueva paleta: azul petróleo #00777B
- **Colores del cliente**: azul petróleo `#00777B` (antes `#0F4C5C`), coral `#FC7B61` (antes `#FF7F6E`) y fondo `#FDF7F1` (antes `#FBF8F2`). La arena `#E8DCC6` no cambia. Los tonos derivados (cabeceras, degradados, fondos suaves y sombras) salen de los nuevos.
- **Contraste**: el blanco sobre `#FC7B61` no llega al mínimo. Los botones de acción usan `#E85A3E` con letra más grande y en negrita, y los textos pequeños, el coral oscuro que ya existía (`#C8432F`). El coral exacto queda en iconos, el botón + y los adornos.
- **Modo oscuro**: los títulos, iconos y textos en petróleo se aclaran en todas las pantallas; en Ajustes, Premium y Colección apenas se leían.
- **Iconos y logos** recoloreados con el mismo dibujo, y también los correos, el código QR y el color de la barra del navegador.

### Ajustes, acceso y seguridad según el Manual Maestro
- **Iniciar sesión** (pantalla 41): diseño de la maqueta. El error es siempre «Correo o contraseña incorrectos» y tarda lo mismo exista o no el correo. Tras **5 fallos con un correo o 30 desde una IP** en 15 minutos hay que esperar; el mensaje dice cuánto.
- **¿Olvidaste tu contraseña?** (42): en lugar de un enlace llega un **código de 6 dígitos** (15 minutos, un solo uso, 5 intentos, 5 códigos por hora) y después se crea la contraseña nueva. Con la verificación en dos pasos, se pide igual. La respuesta es la misma exista o no el correo. Los enlaces ya enviados valen hasta que caduquen.
- **Rehomi Premium** (38): beneficios y dos planes con **precios provisionales** (5,99 $/mes y 49,99 $/año). «Actualizar a Premium» está desactivado: no hay ninguna compra.
- **Free / Premium**: `app/plan.py` reúne los límites y un interruptor por función (`PREMIUM_ONLY`). Hoy todo está incluido en Free.
- **Notificaciones, Ajustes, Datos personales, Seguridad, Plan, Permisos y Colección** (22, 34 a 37, 39 y 40): textos, orden y estilo de la maqueta. Las notificaciones nuevas ya se quedan resaltadas durante la visita.
- **Archivos**: el servidor comprueba el tipo real por el contenido y la duración de audios y videos (tope técnico: 60 minutos los videos y 240 los audios). No se puede leer la duración de los AAC sueltos ni de las grabaciones WebM del navegador: esos se aceptan.
- **Enlaces de archivos**: los del disco (`/uploads`) también van firmados y caducan (entre 6 y 7 horas), como los de R2. «Compartir» envía el archivo; «Copiar enlace» solo lleva a la app y pide iniciar sesión.
- **Logs**: se ocultan tokens, contraseñas, códigos, invitaciones y firmas en todo lo que se registra.
- **Otros límites**: contraseña incorrecta dentro de Ajustes, invitaciones y búsquedas de personas al azar, y registros con correos que ya existen.
- Servidor: tablas nuevas `recovery_codes` y `auth_attempts` (se crean solas al arrancar), `POST /api/auth/recovery-code`. `scripts/migrar_a_r2.py` incluye ahora los álbumes, el chat y los audios de las ideas, que se quedaban sin copiar.

### Inicio y navegación según el Manual Maestro
- **Inicio** (pantalla 26): Tus personas, **Pregunta de hoy** (abre la captura con la pregunta; se apaga con «Preguntas diarias»), **Cápsulas del tiempo** (avisa si hay una abierta sin ver) y Tus recuerdos en cuadrícula. Las solicitudes de conexión y completar el perfil pasan a **Avisos**, y la campana cuenta también las solicitudes; las próximas fechas y «Un día como hoy» están en **Calendario**.
- **Tus personas** (27): tarjetas con la foto grande, candado si es privada o de un menor, relación y número de recuerdos, que ahora cuenta también los que esa persona guardó contigo. El punto para un futuro límite del plan está en `app/plan.py` (hoy, sin límite).
- **Tus recuerdos** (28): filtros Todos, Fotos, Videos y Notas de voz (las notas escritas salen en Todos). «Tus conexiones» ya no mezcla los recuerdos que son solo para ti.
- **Menú del +** (29 y 30): Ideas, Fotos, Videos, Audio y Carta. Dentro de un cofre, la persona ya viene elegida.
- **Nuevo recuerdo** (31): barra de progreso, «Reintentar» sin volver a subir lo ya subido y confirmación «¿Descartar este recuerdo?» también con el botón o el gesto de volver del móvil.
- **Ideas sin cofre** (32): «Solo para mí» es la primera opción. Son siempre privadas: hay que elegirles un cofre desde su detalle para poder compartirlas, y al convertirlas se pide la persona. Una idea compartida no cambia de cofre sin dejar antes de compartirla.
- **Cápsulas** (33 y 18): cada una muestra destinatario, estado y fecha. Antes de sellar, una confirmación con el día, la hora y la zona horaria. La hora es la de la zona con la que se creó, también al editar el borrador desde otro país; quien está en otra zona ve además su hora.
- **Revisión del cofre conectado**: la pregunta para un hijo o hija ya no dice «cuando sea mayor», y varios textos se leen mejor en modo oscuro.
- Servidor: `ideas.person_id` puede ir vacío (la base de datos se actualiza sola al arrancar), `GET /api/ideas?no_person=true`, `GET /api/memories?tagged=true` y `timezone` obligatoria al guardar una cápsula.

### Guía del cofre
- **Cofre según la maqueta** (pantalla 12): seis accesos (Fotos, Videos, Nota de voz, Carta, Cápsula de tiempo e Ideas) y, debajo, Calendario, Chat, Colección y Mapa en una fila más discreta. Después, **Pregunta de hoy** (adaptada a vuestra relación; la respuesta se guarda como idea privada), **Nuestros recuerdos** con «Ver todos (n)», **Momentos destacados**, Recomendaciones y **Mi nota de hoy** si has escrito en el diario de ese cofre. Con el cofre vacío, cada bloque explica qué irá ahí y tiene su botón para crearlo. El lápiz de la foto edita a la persona y el menú ⋯ reúne lo demás.
- **Guía del cofre**: al terminar el registro, una tarjeta recorre las pantallas reales de ese cofre: Fotos, Videos, Notas de voz, Cartas y notas, Cápsulas del tiempo (lista, crear y una vista previa marcada «Ejemplo» de una abierta), Ideas y Calendario. Con «Siguiente», «Atrás», «Paso X de 9» y «Saltar guía». No crea nada en la cuenta, no tapa el botón principal, funciona con teclado y respeta «Reducir movimiento».
- **Final**: en el cofre de un menor, el aviso con candado de que su acceso solo podrá habilitarse cuando cumpla los requisitos de edad de su país y se complete el proceso, con «Preparar su invitación». En los demás, «Ya conoces el cofre de {nombre}». «Ir al inicio» y «Saltar guía» la dan por vista en el servidor.
- **Ajustes → Ayuda y soporte → Ver la guía del cofre**: para repetirla en cualquier cofre. Las cuentas de antes no la ven si no la abren ahí.
- **Calendario del cofre**: acceso directo desde el cofre. Solo enseña los recuerdos, las cápsulas y las fechas de esa persona, con tu formato de fecha y la hora de tu dispositivo.
- «Preguntas diarias» (Ajustes) apaga también la pregunta del cofre. Las ideas de un cofre vacío tienen ahora «Guardar una idea».
- Servidor: `POST /api/me/tour/done` apaga `onboarding_tour_pending`. `npm test` prueba también el recorrido de la guía.

### Registro nuevo según el Manual Maestro
- **Orden nuevo**: Bienvenida → ¿Con quién quieres compartir tu historia? (ninguna opción marcada) → Un espacio para cuidar su historia → ¿Cómo se llama? → Tu primera memoria → Conoce más de Rehomi → Rehomi Premium (dos pantallas) → Verificación de edad → Configura tu cuenta → Completa tus datos personales → **directo al cofre de esa persona**, no al inicio. Los cuatro primeros pasos llevan «Paso 1 de 4».
- **Omitir** solo salta las pantallas informativas y el primer recuerdo; nunca borra el vínculo ni el nombre. La verificación de edad y la cuenta no se pueden omitir. Los datos personales también tienen «Omitir», como en la maqueta: se quedan el nombre y el @usuario sacados del correo.
- **Primer recuerdo antes de tener cuenta**: una foto, un video, una nota de voz o una carta, que se revisa y se confirma. Se guarda en su cofre al crear la cuenta.
- **Borrador en el dispositivo** (IndexedDB, nunca la contraseña): si se cierra la app, retoma en el mismo paso, con el archivo elegido. Al crear la cuenta se crean en orden la persona y el recuerdo, con progreso y reintentos; si falla, no se pierde nada y no se duplica al repetir.
- **Premium es solo informativo**: precios marcados como provisionales, sin compra, sin prueba y sin nada que se active.
- **Contraseña**: mínimo 8 caracteres, con letras y números (ya no exige mayúscula y minúscula). Vale también al cambiarla o restablecerla.
- **Textos de edad**: la app ya no afirma una edad concreta; dice «cuando cumpla los requisitos de edad de su país» en el registro, el cofre de un menor, la invitación, los datos personales, la ayuda y los textos legales provisionales. `MIN_ACCOUNT_AGE` y `MINOR_ACCESS_AGE` siguen igual por dentro y el servidor lo sigue comprobando.
- Servidor: el nombre es opcional al registrarse, y `onboarding_tour_pending` en el usuario queda en verdadero al terminar el registro, que activa la guía del cofre.
- `npm test` en `frontend` prueba el orden, lo que se puede omitir y la subida del borrador.

## 20 de diciembre de 2026

### Colección y Recomendaciones
- **Colección** (antes, Canciones): canciones, videos y enlaces que queréis conservar, en cuatro categorías: **Música y dedicatorias**, **Videos**, **Aprendizaje** y **Otros**. Se comparte entre los dos del cofre, como las canciones: ves lo que tú añadiste para esa persona y, si estáis conectados, lo que ella añadió para ti.
  - Botón **Agregar un enlace**: pegas la URL y se rellenan solos el título, la miniatura y la fuente; tú eliges la categoría y añades una dedicatoria o nota si quieres.
  - Filtro por categoría, **Recientes / Más antiguos**, buscador y la lista de categorías con su contador. Cada enlace con miniatura (y la duración si se sabe), título, fuente, nota o descripción, fecha y menú ⋯ (Abrir, Editar, Eliminar; editar y eliminar solo lo tuyo).
  - YouTube, Spotify, Vimeo, SoundCloud y Apple Music se reproducen dentro de la app con su reproductor oficial; el resto se abre en otra pestaña.
  - Tus canciones de antes ya están en «Música y dedicatorias», con su título, artista, nota y fecha. El acceso «Canciones» del cofre es ahora «Colección» y los enlaces antiguos siguen funcionando.
  - Cuando añades algo, la otra persona recibe un aviso en la app y en el móvil.
- **Recomendaciones**: el botón coral del cofre abre ahora una pantalla, «Ideas para la historia de {nombre}», y muestra cuántas hay. Salen de reglas sencillas con lo que ya habéis guardado (sin IA): cumpleaños, aniversario o fecha especial en los próximos 30 días → cápsula; «Hace un año…»; hitos de la infancia por edad en los cofres de hijo/hija que aún no estén guardados; mucho tiempo sin guardar nada; tipos de recuerdo que faltan (audio, video, carta), y 1 o 2 preguntas pensadas para vuestra relación. Cada tarjeta abre lo necesario ya rellenado, y **Descartar** o **Ya lo hice** hacen que esa recomendación no vuelva a salir. Como mucho 6, primero las fechas próximas.
- **Límite de vistas previas**: como mucho 30 enlaces nuevos por persona y hora (las vistas previas que ya estaban guardadas no cuentan). Si se pasa, la app pide con calma «Espera un poco antes de añadir más enlaces». El límite se lleva en la base de datos, así que vale aunque el servidor tenga varias copias funcionando.
- Servidor: la vista previa de los enlaces se lee en el servidor (oEmbed de YouTube, Vimeo, Spotify y SoundCloud; Open Graph para el resto, también Apple Music) con protección contra SSRF. Las reglas de las recomendaciones están en `backend/app/recommendations.py`.

### Ajustes y seguridad de la cuenta
- **Ajustes nuevo**, en secciones como la maqueta: **Mi cuenta** (Datos personales, Seguridad de la cuenta y Mi perfil), **Plan y almacenamiento** (Rehomi Premium, Plan actual «Rehomi Free · Gratis» y la barra de espacio usado), **Preferencias** (Preguntas diarias, Notificaciones, Vibración, Idioma «Español» y Formato de fecha), **Privacidad** (Política de privacidad, Normas de contenido, Permisos y privacidad, Tus personas y Avisos), **Ayuda y soporte**, **Cerrar sesión** y, abajo, **Eliminar cuenta** con su confirmación de siempre. «Exportar mis datos» sigue en Próximamente.
- **Datos personales**: foto, nombre, **apellido** (nuevo, opcional), @usuario (único; avisa mientras escribes si está libre), correo y fecha de cumpleaños (opcional, nunca por debajo de la edad mínima).
  - **Cambiar el correo**: con tu contraseña, te enviamos un código de 6 cifras al correo nuevo (caduca en 15 minutos, 5 intentos). El correo solo cambia al confirmar el código, y avisamos al correo anterior.
- **Seguridad de la cuenta**:
  - **Cambiar contraseña** (actual, nueva y repetir, con mostrar/ocultar). Al cambiarla se cierra la sesión en los demás dispositivos.
  - **Verificación en dos pasos** (Google Authenticator, Authy…): QR (o la clave para escribirla) y el primer código; 8 códigos de recuperación de un solo uso que se ven una vez y se pueden descargar o copiar; generar códigos nuevos y desactivarla piden la contraseña. Con ella activa, el login pide el código después de la contraseña (también al entrar con el enlace de «Olvidé mi contraseña»). Tras 5 códigos incorrectos hay que esperar 15 minutos.
  - **Dispositivos y sesiones**: dispositivo y navegador, ciudad aproximada (solo en Vercel), último uso y «Este dispositivo»; cerrar cada una o todas las demás, con efecto inmediato.
  - **Recuperar tu cuenta**: cómo funcionan el enlace por correo y los códigos de recuperación.
- **Plan y almacenamiento**: el espacio que ocupan de verdad tus archivos sobre 5 GB, lo que incluye Rehomi Free (solo lo que la app hace hoy) y **Rehomi Premium · Próximamente**, sin precios ni pagos. Todavía no se bloquea ninguna subida.
- **Preferencias**: si apagas **Preguntas diarias**, desaparece «Idea para hoy». El **Formato de fecha** (DD/MM/AAAA, MM/DD/AAAA o AAAA-MM-DD) se aplica en toda la app. Las dos cosas se guardan en tu cuenta.
- **Permisos y privacidad**: Fotos y vídeos, Cámara, Micrófono y Notificaciones con su estado real (Permitido, Pedir, Bloqueado o «Se pedirá al usarlo»), un botón para pedirlo y, si está bloqueado, cómo cambiarlo en iPhone y Android. Debajo, quién puede ver tus recuerdos y cómo se protegen tus datos.
- **Centro de ayuda** con 11 preguntas frecuentes (en `frontend/src/pages/settings/helpFaq.js`) y **Contactar con Rehomi** (solo si hay `SUPPORT_EMAIL`).
- Servidor: sesiones en el servidor (cada token lleva su sesión y se comprueba en la misma consulta que ya cargaba el usuario; los tokens anteriores pasan solos a una sesión), tamaño de cada archivo al subirlo (los antiguos se miden una vez en segundo plano), columnas nuevas del usuario (apellido, preferencias, dos pasos) que se añaden solas al arrancar. `FREE_STORAGE_GB` y `SUPPORT_EMAIL` en la configuración; `pyotp` y `cryptography` en requirements.

### Registro nuevo y cofres de menores
- **Registro en 7 pasos** (sustituye al registro y a la bienvenida anteriores; el login no cambia):
  1. **Bienvenida**: "Conserva hoy los momentos que mañana tendrán significado.", con **Comenzar mi historia** y **Ya tengo una cuenta**.
  2. **Verificación de edad**: con menos de 18 años no deja seguir y lo explica con cariño. El servidor también lo comprueba y guarda la fecha de nacimiento.
  3. **Crea tu cuenta**: nombre, correo y contraseña, con enlaces a los Términos y a la Política de privacidad. El @usuario se crea a partir del correo y se puede cambiar en el perfil.
  4. **¿Con quién quieres compartir tu historia?**: hijo o hija, pareja, mamá o papá, hermano o hermana, amigo o amiga, u otra persona.
  5. Solo con hijo o hija: **Sobre los recuerdos de tu hijo/a** (tú administras su cofre, su acceso llegará más adelante y es un espacio privado y seguro).
  6. **Datos del cofre**: nombre, apodo y, en hijo o hija, la fecha de nacimiento (opcional).
  7. **Tu primera memoria**: Fotografía, Video, Nota de voz o Carta, que abren Nuevo recuerdo con la persona ya puesta, u **Omitir**.
  - Barra de progreso, botón atrás y, si se cierra la app a mitad, retoma donde se quedó (la contraseña nunca se guarda en el móvil).
  - Las cuentas que ya existían no pasan por el registro nuevo.
- **Cofre de un menor**: al crear el cofre de un hijo o hija sin fecha de nacimiento o menor de edad, queda marcado como cofre de menor (se puede cambiar al editar la persona). En su cofre, el bloque "El cofre de {nombre}" con la **apertura estimada** ("18 años (nov 2043)" o "Cuando cumpla 18 años") y **Preparar su invitación**.
- **Invitación al cofre**: un enlace y un código (como U4UY-232X) para copiar o compartir cuando quieras. Quien la usa crea su propia cuenta (18 años o más) y, al aceptarla, queda conectado a ese cofre, que deja de ser de menor. Sirve una vez, se puede anular y volver a generar. Un cofre de menor no se puede conectar por @usuario, QR ni solicitud.
- **Textos legales** en /terminos, /privacidad y /normas, provisionales y marcados como "Texto pendiente de revisión legal".
- Las edades (18 para crear cuenta y 18 para abrir el cofre) están en la configuración (`MIN_ACCOUNT_AGE` y `MINOR_ACCESS_AGE`), pendientes de confirmar.

### Cofre nuevo e Ideas del día
- **Cabecera del cofre**: la foto de la persona, ahora en círculo, "El cofre de {nombre}" y "{relación} · Desde {año}". Debajo, **Espacio privado compartido** si estáis conectados o **Solo tú por ahora** si aún no.
- **La historia de {nombre}**: los últimos recuerdos en una tira horizontal (con "Ver todo"), los **Momentos destacados** (con su hito o la estrella, el título y la fecha) y la nota del cofre escrita a mano.
- **Accesos del cofre**: Fotos, Videos, **Audios** (nuevo), **Notas** (nuevo), Cápsulas, Ideas, Canciones, Chat, Calendario y Mapa.
- **Una página por tipo**, todas con el selector **Mes / Año** arriba (se recuerda en el móvil) y una cabecera común: flecha atrás, título, un corazón de línea fina y **+**, que abre la creación de ese tipo con la persona ya puesta.
  - **Fotos con {nombre}** y **Videos con {nombre}**: "Momentos destacados (n)" plegable arriba y la cuadrícula por mes o año, con cada grupo plegable y el título encima de cada foto (▶ en los videos).
  - **Audios con {nombre}**: destacados arriba y la lista por mes o año, con la onda, el título, la fecha y la duración, el botón de escuchar (suena uno a la vez) y el menú ⋯ (Ver el recuerdo, Descargar).
  - **Notas con {nombre}**, con dos pestañas: **Diario** (las notas escritas, con la fecha en un bloque NOV / 28 / Vie, las primeras líneas y la foto si la tiene) y **Cartas y notas** (las cartas de vuestras cápsulas que se pueden leer y las ideas escritas que compartís).
  - **Cápsulas del tiempo**: "Un regalo para el futuro" con **Crear una cápsula**, pestañas **Enviadas (n)** / **Recibidas (n)**, el grupo "Para {nombre}" con su resumen y, dentro, las cápsulas por mes o año de apertura; al final, la nota **Espacio privado**. La lista general de Cápsulas estrena la misma tarjeta, pestañas y nota.
  - **Ideas con {nombre}**: por mes o año; si no hay, "Sin ideas compartidas" con **Ver mis ideas**. El **+** abre la captura rápida con la persona puesta.
- **Ideas**:
  - **Idea para hoy**: una pregunta al día (la misma para todo el mundo ese día, de una lista de 60) con **Guardar mi respuesta**, que abre la captura rápida con la pregunta puesta. La pregunta se guarda con la idea y se ve encima de la respuesta, en la lista y en el detalle.
  - **Mis ideas guardadas** con el contador, el buscador (que también busca en las preguntas), las personas con su foto y las categorías. Cada tarjeta lleva la foto y el nombre, la categoría, la fecha relativa ("Ayer · 22:53"), el texto y si es **Privada** o **Compartida**.
- **Botón +**: "Guarda un recuerdo" con **Ideas · Inspiración para crear nuevos recuerdos** a todo el ancho, debajo Fotos, Video, Notas (de voz) y Cartas en dos columnas, y **Ver mis ideas** al final.
- Iconos de línea de 2 px en toda la app. Modo oscuro, "Reducir movimiento", lector de pantalla y navegación con teclado en todo lo nuevo.
- Servidor: las ideas guardan la pregunta del día (columna nueva `question`, opcional; se añade sola al arrancar) y la galería del cofre indica qué fotos y videos son destacados.

## 4 de diciembre de 2026

### Ideas desde el botón +
- **Guardar una idea** pasa al botón **+** coral de la barra inferior: **Idea** es la primera opción del menú ("Graba un pensamiento") y abre directamente la captura rápida, desde cualquier pantalla.
- Debajo de las opciones, **Ver mis ideas** lleva a la lista de ideas.
- El inicio ya no tiene el bloque del micrófono ni la tarjeta **Ideas**, y pasa directamente de **Tus personas** al resto de secciones.
- La captura rápida se descarga solo la primera vez que se abre, así que el inicio carga un poco menos.

### La app va más rápida
- **Chat al instante**: tu mensaje aparece en cuanto lo envías, con un relojito mientras llega; si falla, queda marcado **No enviado · Reintentar** (o Descartar). Las fotos y las notas de voz se ven con la vista previa del móvil mientras se suben.
- **Mensajes nuevos antes**: con el chat abierto se pregunta cada 2 segundos solo por lo nuevo (no toda la conversación); tras 30 segundos sin mensajes, cada 5; con la app en segundo plano, nada. "Visto" se actualiza igual.
- **Todo responde al momento**: reacciones, comentarios en recuerdos y cápsulas, destacar ⭐, marcar avisos como leídos, guardar, compartir y dejar de compartir ideas cambian en pantalla al tocar; solo se deshacen si el servidor da error. Guardar una idea cierra la hoja al momento; si no se pudo guardar, se vuelve a abrir con lo que habías grabado y escrito.
- **Pantallas sin esperas**: inicio, cofre, recuerdos, cápsulas, calendario e ideas enseñan primero lo último que viste y se actualizan por detrás. Lo guardado se borra al cerrar la pestaña o la sesión, y cada cambio refresca solo lo afectado.
- **El servidor responde primero**: los avisos al móvil, los correos y la búsqueda del lugar en el mapa ya no hacen esperar. En Vercel, donde no se garantiza el trabajo después de responder, los avisos salen todos a la vez y la espera tiene un tope de 2 segundos; el lugar del mapa se completa al abrir el mapa si no dio tiempo.
- **Menos consultas**: la lista de cápsulas pasa de 40 consultas a 6 y la de avisos de 32 a 3.
- **Imágenes más ligeras**: en listas y miniaturas se cargan solo las que se ven; con Cloudinary, además, en tamaño pequeño.
- **Medición**: cada respuesta lleva la cabecera `Server-Timing` y las peticiones de más de 300 ms quedan en el registro.

### Ideas
- **Guarda una idea en segundos**: pensamientos, experiencias, aprendizajes y enseñanzas que quieres conservar y quizá compartir más adelante. En el inicio hay un botón grande de micrófono, **Guardar una idea**, y un acceso **Ideas** con una bombilla.
- La captura rápida se abre lista para grabar (el audio es lo principal; al terminar de grabar queda puesto). Debajo, **Añadir texto** y **Añadir referencia**, plegados; el cofre en fila de caras (recuerda el último que usaste) y la categoría opcional: Pensamiento, Experiencia, Aprendizaje, Enseñanza, Consejo u Otra. La fecha y la hora se guardan solas. Al guardar: "Idea guardada · solo tú la ves".
- **Ideas**: tus ideas agrupadas por día ("Hoy", "Ayer"…), con filtros por cofre y por categoría y búsqueda. Cada una muestra la cara del cofre, el inicio del texto o el reproductor, la categoría, la hora y si es **Privada**, **Compartida** o **Convertida en recuerdo/cápsula** (con enlace).
- **Detalle**: editar el texto, las referencias (los enlaces se pueden abrir) y la categoría; regrabar, añadir o quitar el audio.
- **Compartir con {nombre}**, con confirmación: "podrá verla en vuestro cofre". Si aún no tiene cuenta, queda compartida y la verá cuando os conectéis. Le llega un aviso en la app y en el móvil: "{nombre} compartió una idea contigo". También **Dejar de compartir**.
- **Convertir en…** Nota, Carta, Foto, Video, Audio o Cápsula del tiempo: se abre Nuevo recuerdo o Nueva cápsula con la persona y el texto ya puestos, y la nota de voz si es un audio o una cápsula (sin volver a subirla). La idea no se borra: queda marcada como convertida.
- **Ideas en el cofre**: nuevo acceso en la fila del cofre con solo las ideas compartidas entre los dos. Si no hay: "Aquí aparecerán las ideas que decidáis compartir".
- **Privacidad**, comprobada en el servidor en cada petición: solo su autor ve, edita, comparte o borra una idea; la otra persona solo ve las compartidas, si estáis conectados, y sin poder cambiarlas. Al desconectaros deja de verlas. Borrar la cuenta o a la persona borra sus ideas.
- Las páginas de ideas se descargan solo al abrirlas.

### Marca del Manual de identidad 2026
- **Paleta** del manual: azul petróleo `#0F4C5C` (base), azul profundo `#083D4A` (contraste), arena `#E8DCC6`, coral `#FF7F6E` (acento puntual), papel `#FBF8F2` (fondo) y azul Rehomi `#00777B` (color del logotipo). Sombras, fondos con ondas, confeti de las cápsulas, QR y modo oscuro ajustados a los nuevos tonos.
- **Tipografías**: Manrope sigue en textos (se añade el peso 300) y **Tangerine** sustituye a Allura en cartas, notas y frases; los tamaños suben un 20 % porque Tangerine es más pequeña.
- **Lema** bajo el logo: "Tú y yo, unidos por siempre".
- **Logos e iconos nuevos** generados desde los originales del manual: logo para fondo claro, para modo oscuro y blanco; icono de la app, favicon, icono de iPhone a sangre, icono *maskable* para Android e `icon-1024.png` para la App Store; imágenes de bienvenida, Acerca de, splash, cofre abierto y cabecera de los correos.
- **Correos**: colores del manual, botón en petróleo y el lema en la cabecera.

## 25 de noviembre de 2026

### Abrir y sellar cápsulas, con magia
- **Abrir**: la primera vez que ves abierta una cápsula que te dejaron, el sello de lacre tiembla, se agrieta y se parte, la solapa se abre, sube la carta y caen pétalos con "Esta cápsula te esperaba desde el {fecha}". El móvil vibra al romperse el sello. Solo pasa una vez, también si la abres después en otro móvil.
- **Sellar**: la carta se dobla y entra en el sobre, cae el sello con un pequeño rebote y vibración, y aparece "Sellada hasta el {fecha} a las {hora}" con un candado que se cierra.
- Las dos se pueden saltar y, si el móvil tiene activado "Reducir movimiento", son un fundido sin movimiento. El lector de pantalla anuncia los textos.
- "Lista para abrir" en Cápsulas significa ahora "abierta y aún sin ver" (antes, abierta en los últimos 14 días).

### El cofre, un espacio privado entre los dos
- Cabecera nueva: foto grande con corazón, "El cofre de {nombre}", "{relación} · Desde {año}" y "Espacio privado compartido".
- **Desde**: el año en que os conocisteis, que se anota al editar la persona. Si no se anota, el año en que os conectasteis (o en que la añadiste).
- Accesos en una fila que se desliza: **Foto**, **Video**, **Canciones**, **Cápsula**, **Chat**, **Calendario** y **Mapa**.
  - Foto y Video: todas las fotos o videos de los recuerdos que compartís, también los de los álbumes.
  - Cápsula: solo las cápsulas entre los dos (enviadas y recibidas), con la lista de siempre.
  - Calendario: solo sus fechas, las cápsulas entre los dos y vuestros recuerdos, con el mismo panel del día.
- **Nuestros recuerdos**: el último en grande (con ▶ si es un video) y miniaturas, con "Ver todo".
- **Momentos destacados**: los hitos y los recuerdos que marques con ⭐ ("Destacar en el cofre" en el menú del recuerdo; solo quien lo guardó).
- **Recomendaciones**, calculadas sin IA: su próximo cumpleaños o fecha especial (→ crear una cápsula para ese día), "un día como hoy" y "hace X días que no guardáis un recuerdo" (→ nuevo recuerdo).
- Dentro del cofre solo se ve lo compartido entre los dos, con la regla de siempre; Cápsulas, Calendario y el resto de la app siguen mostrando todo.

### Notas de voz grabadas en la app
- El botón **Audio** de Nueva cápsula ofrece **Grabar ahora** o **Elegir archivo**.
- La grabadora deja grabar, pausar y seguir, escuchar, repetir y añadir. En el iPhone graba en M4A; en el resto de navegadores, en WebM u Ogg. También se usa en Nuevo recuerdo y en el chat.

### Chat privado
- Conversación solo entre los dos, si estáis conectados: texto, fotos y notas de voz, con la hora, "Visto" y la opción de borrar tus mensajes.
- Los mensajes nuevos llegan mientras el chat está abierto (cada pocos segundos), con aviso en el móvil y un punto rojo con los no leídos en el botón Chat.
- Si la persona aún no tiene cuenta: "Podréis chatear cuando {nombre} se conecte".

### Canciones
- Vuestras canciones con título, artista, enlace de Spotify, YouTube o Apple Music y una nota ("la de nuestra boda"). Se escuchan con el reproductor oficial de cada servicio, que se carga al tocar "Escuchar".
- Cada uno puede añadir canciones y borrar las suyas.

### Mapa
- Mapa de OpenStreetMap con los recuerdos que compartís y tienen lugar; cada punto lleva su foto y al tocarlo se abre el recuerdo. Debajo, la misma lista de lugares.
- Al guardar un recuerdo con lugar, la app busca sus coordenadas en OpenStreetMap (Nominatim). Si no lo encuentra, el recuerdo se guarda igual, sin punto en el mapa.

### Rendimiento
- El mapa, el chat, las canciones y Conectar (con el lector de QR) se descargan solo al abrirlos: la app arranca con menos peso.

## 22 de noviembre de 2026

### Calendario: cápsulas y recuerdos
- El calendario se ve siempre, aunque aún no tengas ninguna fecha: puedes tocar un día y anotar la primera. "Sin fechas todavía" aparece debajo.
- Las cápsulas (enviadas y recibidas) salen el día en que se abren, con su estado; los recuerdos, el día en que ocurrieron. Al tocarlos en el panel del día se abren.
- Cada día lleva un punto por tipo: cumpleaños, fecha especial, cápsula y recuerdo.
- El filtro tiene "Solo cápsulas" y "Solo recuerdos". En "Próximos eventos" también salen las cápsulas que están por abrirse.
- De una cápsula recibida que aún no se ha abierto solo se ve el título, quién la envió y cuándo se abre.

### Calendario: panel de cada día
- Se puede tocar cualquier día del calendario: se abre un panel con la fecha escrita ("Jueves 5 de noviembre de 2026") y lo anotado ese día, o "Nada anotado este día".
- **Crear una cápsula que se abra este día** (hoy o días futuros): abre Nueva cápsula con esa fecha ya puesta.
- **Guardar un recuerdo de este día** (hoy o días pasados): abre Nuevo recuerdo con esa fecha.
- **Anotar una fecha especial**: eliges la persona, si es su cumpleaños o una fecha con nombre (p. ej. "Aniversario") y el año. Se repite cada año en el calendario. Si ya tenía una fecha de ese tipo, avisa antes de reemplazarla.
- El panel se cierra tocando fuera, con la ✕, con Escape o deslizando hacia abajo, y se puede usar con teclado y lector de pantalla.

### Cápsulas: lista por persona y nueva cápsula en una pantalla
- **Recibidas** y **Enviadas** se agrupan por persona: cara, nombre y "N cápsulas · la próxima se abre en X días". Al tocar el grupo se despliega.
- Los grupos con una cápsula que ya se puede abrir van primero y desplegados; el resto, plegados y por la próxima fecha de apertura.
- Botón de filtro junto a las pestañas: por estado (todas, selladas, abiertas, borradores) y buscar persona por nombre.
- **Nueva cápsula** en una sola pantalla: "Un mensaje para el futuro", las caras en fila para elegir a quién, la carta en papel con renglones que crece al escribir, tres botones grandes (**Fotos**, **Videos** y **Audio**) y la fecha escrita como frase ("Se abrirá el 17 de noviembre de 2027 a las 9:00"), que al tocarla deja cambiar el día y la hora.
- La API de cápsulas devuelve `author_id`, para no mezclar a dos personas que se llamen igual.

### Audios desde el iPhone
- En el iPhone ya se pueden elegir audios desde **Archivos** (iCloud Drive y "En mi iPhone"): M4A, MP3, WAV, AAC y las notas de voz de WhatsApp (.opus).
- En las cápsulas hay dos botones: **Fotos y videos** y **Audio**. El de audio abre directamente Archivos.
- Si el iPhone entrega el archivo sin tipo o con un nombre de tipo distinto (audio/x-m4a, audio/mp3, audio/vnd.wave, audio/opus…), la app lo deduce de la extensión y el servidor lo acepta.
- Se guarda el archivo original, sin convertirlo, y se escucha con el reproductor de la app.

## 5 de noviembre de 2026

### Nuevo estilo visual
- Paleta de la guía de marca: petróleo `#064F5B`, arena `#E9DCC6`, crema `#F8F7F1`, coral `#E98F7D` y gris `#6B7F86`.
- Tipografías Manrope (textos) y Allura (frases).
- Cabeceras en petróleo con ondas y la línea con el corazón; "Tus personas" en una tarjeta sobre la cabecera del inicio.
- Fotos y avatares en rectángulo redondeado; "Tus personas" en cuadrícula de fotos.
- Logo blanco para fondos oscuros y barra inferior con indicador de pestaña activa.

### Avisos en el móvil (Web Push)
- Aviso en el móvil cuando te etiquetan en un recuerdo (foto, video, audio, carta), cuando comentan, con las solicitudes de conexión y con las cápsulas del tiempo.
- Al tocar el aviso se abre la pantalla correspondiente.
- Se activa una vez en cada móvil desde el inicio, Avisos o Ajustes. En iPhone hace falta tener la app añadida a la pantalla de inicio (iOS 16.4 o posterior).
- Las claves de los avisos se crean solas y se guardan en la base de datos.

## 4 de noviembre de 2026

- Dominio propio: **rehomi.app** (www redirige a rehomi.app).
- Botón **+** en el centro de la barra inferior para guardar foto, video, audio o carta.
- Logo oficial de Rehomi en el acceso, el inicio, la pantalla de carga, Ajustes, los correos y el icono de la app.
- Relación personalizada al elegir **Otro** (primo, mejor amigo…).
- **Apodo cariñoso** con emoji sugerido; la otra persona ve "Erwin dice que eres su primo y te apoda «el Orejón» 😂".
- **Tu familia** en el perfil (pareja, padres, hermanos, hijos), enlazada a los cofres de tus personas.
- **Perfil de las personas conectadas**: foto, @usuario, frase, cumpleaños y familia.
- **Avisos en la app y por correo** cuando te etiquetan en un recuerdo o comentan, con campanita en el inicio.
