/**
 * "Idea para hoy": una pregunta al día sobre recuerdos, familia, aprendizajes y deseos.
 * Se elige por la fecha (el número de día desde el 1 de enero de 1970, en la hora del móvil), así que todo el mundo
 * ve la misma pregunta el mismo día y cambia a medianoche. Para añadir preguntas, ponlas al final: si se
 * insertan en medio, cambia la pregunta de los días siguientes.
 */
export const QUESTIONS = [
  '¿Qué momento de este año te gustaría que nunca olvidáramos?',
  '¿Cuál es el primer recuerdo que tienes de tu infancia?',
  '¿Qué te enseñaron tus abuelos que todavía haces?',
  '¿Qué olor te lleva de vuelta a casa?',
  '¿Qué canción te recuerda a alguien que quieres?',
  '¿Cuál fue el mejor consejo que te dieron y quién te lo dio?',
  '¿Qué te gustaría que supieran de ti dentro de veinte años?',
  '¿Qué receta de la familia no debería perderse nunca?',
  '¿Cuándo fue la última vez que te reíste hasta llorar?',
  '¿Qué aprendiste de un error que hoy agradeces?',
  '¿Qué lugar te hace sentir en paz?',
  '¿Cómo era un domingo cualquiera cuando eras pequeño o pequeña?',
  '¿Qué te gustaría enseñarle a alguien de tu familia?',
  '¿Qué pequeño gesto de alguien te cambió el día hace poco?',
  '¿Qué viaje recuerdas con más cariño?',
  '¿Qué deseas para las personas que más quieres?',
  '¿Qué palabra o frase se dice mucho en tu familia?',
  '¿De qué estás más orgulloso u orgullosa este año?',
  '¿Qué tradición te gustaría mantener siempre?',
  '¿Quién te hizo sentir valiente cuando lo necesitabas?',
  '¿Qué querías ser de mayor cuando eras niño o niña?',
  '¿Qué cosa sencilla te hace feliz?',
  '¿Qué historia te contaban antes de dormir?',
  '¿Cómo os conocisteis tú y alguien importante para ti?',
  '¿Qué día te gustaría volver a vivir, aunque fuera una hora?',
  '¿Qué has aprendido de tu madre o de tu padre?',
  '¿Qué te gustaría decirle a tu yo de hace diez años?',
  '¿Qué foto guardas como un tesoro y por qué?',
  '¿Qué te ayuda a seguir adelante en los días difíciles?',
  '¿Qué broma o anécdota familiar se cuenta en cada reunión?',
  '¿Qué te gustaría hacer juntos antes de que acabe el año?',
  '¿Qué libro, película o canción te marcó?',
  '¿Cuál es tu recuerdo favorito de una Navidad o de unas vacaciones?',
  '¿Qué has aprendido sobre el amor con los años?',
  '¿Qué cualidad admiras de alguien de tu familia?',
  '¿Qué te gustaría que recordaran de este momento de tu vida?',
  '¿Qué juego de la infancia te encantaba?',
  '¿Qué miedo superaste y cómo lo hiciste?',
  '¿Qué es lo más bonito que te han dicho nunca?',
  '¿Qué sueño tienes todavía por cumplir?',
  '¿Cómo era la casa donde creciste?',
  '¿Qué aprendiste de una amistad que se acabó?',
  '¿Qué te hace sentir orgullo de dónde vienes?',
  '¿Qué gesto tuyo crees que te define?',
  '¿Qué momento con un hijo, un sobrino o un nieto no quieres olvidar?',
  '¿Qué te gustaría agradecer hoy y a quién?',
  '¿Qué noticia te hizo saltar de alegría?',
  '¿Qué consejo le darías a alguien que empieza a formar una familia?',
  '¿Qué has descubierto de ti este último mes?',
  '¿Qué plato te recuerda a una persona concreta?',
  '¿Qué te gustaría seguir haciendo cuando seas mayor?',
  '¿Qué recuerdo tienes de tu primer día de colegio o de trabajo?',
  '¿Qué es para ti un buen día?',
  '¿Qué carta te gustaría escribir y a quién?',
  '¿Qué aprendiste de alguien mucho más joven que tú?',
  '¿Qué momento de hoy merece guardarse?',
  '¿Qué te dirías para darte ánimo ahora mismo?',
  '¿Qué lugar te gustaría enseñarle algún día a alguien que quieres?',
  '¿Qué heredaste de tu familia, aparte de cosas?',
  '¿Qué deseo le pides al año que viene?',
]

/** La pregunta del día, igual para todo el mundo ese día. */
export function questionOfDay(date = new Date()) {
  const days = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
  return QUESTIONS[((days % QUESTIONS.length) + QUESTIONS.length) % QUESTIONS.length]
}
