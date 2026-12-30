# Pendiente de revisión legal

Estos textos son un **borrador provisional**, en español y en inglés. Tiene que revisarlos una persona experta antes de
darlos por definitivos (el JSON no admite comentarios, por eso se anotan aquí):

| Texto | Español | Inglés | Estado |
|---|---|---|---|
| Términos de uso | `es/legal.json` → `terminos` | `en/legal.json` → `terminos` | **Pendiente de revisión legal** |
| Política de privacidad | `es/legal.json` → `privacidad` | `en/legal.json` → `privacidad` | **Pendiente de revisión legal** |
| Normas de contenido | `es/legal.json` → `normas` | `en/legal.json` → `normas` | **Pendiente de revisión legal** |
| Declaración de edad del registro | `es/registro.json` → `al-continuar-declaras-*`, `esta-informacion-*` | `en/registro.json`, mismas claves | **Pendiente de revisión legal** |
| Aceptación al crear la cuenta | `es/registro.json` → `al-crear-tu-cuenta-*` | `en/registro.json`, misma clave | **Pendiente de revisión legal** |

El inglés es una traducción del borrador español, no un texto redactado para un país concreto.

Mientras un documento esté pendiente, la app enseña el aviso «Texto pendiente de revisión legal» (`PENDING` en
`src/pages/legal/legalTexts.js`). Al aprobarlo: cambiar los dos idiomas a la vez, quitarlo de `PENDING` y de esta tabla.
