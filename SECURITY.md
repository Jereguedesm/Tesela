# Seguridad de Tesela

Tesela es un único archivo HTML sin servidor. Los textos viven en el equipo (carpeta o navegador) y, si se conecta, en el Google Drive del usuario. Este documento resume cómo está protegido, qué se revisó y qué queda abierto. Las pruebas automáticas están en `tests/security.mjs` (Chrome real).

## Cómo reportar un problema

Abrí un *issue* en el repositorio sin incluir datos personales ni claves. Si el problema permite leer o modificar textos ajenos, describilo sin publicar un ejemplo listo para usar.

## Protecciones

- **Política de seguridad del contenido (CSP)** en el propio HTML: `default-src 'none'`; scripts solo por hash (los de este archivo) y los de Google necesarios para Drive; sin `eval`, sin atributos `on…`, sin `<object>`, sin `<base>`, sin envío de formularios. La red solo puede ir al mismo sitio y a las APIs de Google.
- **Todo lo que viene de un proyecto se trata como hostil**: títulos, notas, fichas, momentos, estados e idiomas se escapan al mostrarlos; `project.json` se sanea al abrir (ids solo `[A-Za-z0-9_-]`, rutas solo `bloques/<id>.md`, estado, idioma y tipo de ficha solo con valores conocidos). Un archivo con nombre raro se migra a una ruta segura sin perder el texto.
- **Enlaces**: solo `http`, `https`, `mailto` y anclas `#`, en el editor, en el texto final y en las exportaciones (DOCX, EPUB, Google Docs).
- **Archivos comprimidos** (.zip, .docx, .epub): máximo 64 MB de entrada, 128 MB descomprimido y 20.000 archivos; entradas con `../` o rutas absolutas se ignoran.
- **Google Drive**: permiso `drive.file` (Tesela solo ve lo que crea o lo que el usuario elige). El token vive solo en memoria, dura una hora y se revoca al desconectar. Nombres de Drive con `/`, `\`, `.` o `..` se ignoran. Los archivos importados quedan en solo lectura: la app corta cualquier pedido que no sea de lectura sobre ellos.
- **Clave de API del selector de Google**: no se publica. Se pega en la app y queda solo en ese navegador (`localStorage`); no viaja a Drive, a los proyectos ni a las exportaciones, y se borra desde el panel de Drive («Borrar la clave de este navegador»).
- **Incrustación**: Tesela se niega a funcionar dentro de un `<iframe>` de otra página (GitHub Pages no permite la cabecera `frame-ancestors`).
- **Gancho de pruebas**: solo se acepta servido desde `127.0.0.1` o `localhost`.

## Auditoría del 30/12/2026 (v8.3)

| Gravedad | Hallazgo | Estado |
|---|---|---|
| Alta | XSS guardado: el campo `status` de un bloque en `project.json` (de un .zip importado, de Drive o editado a mano) se insertaba sin escapar en el índice. Podía ejecutar código en el sitio y usar la sesión de Drive. | Corregido (valores permitidos + escape). Prueba: proyecto hostil en todos los campos y vistas. |
| Media | Sin CSP: cualquier inyección futura corría sin límites. | Corregido (CSP estricta con hashes). |
| Media | Ids y rutas de `project.json` sin sanear (comillas, `../`): rompían la apertura y eran vía de inyección en atributos y selectores. | Corregido (saneado y migración segura). |
| Media | .zip y .docx «bomba»: uno de 150 KB que se expande a 150 MB se aceptaba (cuelgue o cierre de la pestaña con texto sin guardar). | Corregido (límites). |
| Media | Incrustación en otra página (clickjacking). | Corregido (la app se detiene dentro de un iframe). |
| Media | Todos los sitios de `jereguedesm.github.io` (Tesela, Polychess, Cuerda) comparten origen: un error en uno podría leer el almacenamiento del navegador de Tesela, y el ID de cliente de Google acepta pedidos desde cualquiera de ellos. | **Abierto**: ver recomendaciones. |
| Baja | Nombres de archivo de Drive con `/` o `..` se convertían en rutas del proyecto. | Corregido. |
| Baja | Entradas de .zip con `../`. | Corregido. |
| Baja | Enlaces con protocolos raros (`data:`, `file:`…) en el editor y el texto final. | Corregido. |
| Baja | Gancho de pruebas aceptado en cualquier sitio. | Corregido. |
| Baja | La clave de API no se podía borrar desde la app. | Corregido. |
| Info | Secretos en el historial de git (main y gh-pages): ninguno. Autor único con correo `noreply`. El ID de cliente es público por diseño. | Sin hallazgos. |
| Info | Dependencias embebidas (TipTap 3.35, tiptap-markdown 0.9, markdown-it 14, fflate 0.8, d3-force 3, SortableJS 1.15.7): `npm audit` sin vulnerabilidades conocidas. | Sin hallazgos. |
| Info | Service worker: solo cachea pedidos GET del mismo sitio; el HTML va primero a la red. | Sin hallazgos. |

## Segunda tirada (30/12/2026, v8.5 y v8.5.1)

| Gravedad | Hallazgo | Estado |
|---|---|---|
| Media | Expresión de enlaces `[[ ]]` cuadrática: un texto armado de 280.000 caracteres (corchetes escapados) trababa la app 5 s, y crecía al cuadrado. | Corregido: largo de nombre acotado (300). Ahora 0,4 s en 320.000 caracteres hostiles, lineal. |
| Baja | JSON de proyectos, versiones y preferencias sin filtro de `__proto__`/`constructor`. No se encontró contaminación explotable, pero dependía de cómo se usara cada objeto. | Corregido: `safeJSON` en todos los puntos de lectura; ids reservados se renombran. |
| Baja | DOCX con `DOCTYPE`/`ENTITY` (bomba de entidades). El navegador ya limita la expansión, pero no hay motivo para aceptarlo. | Corregido: se rechaza en 0 ms. |
| Media | Historial de versiones (`.versiones/indice.json`, que puede venir en un .zip o de Drive) sin validar: su `id` y su cantidad de palabras entraban al HTML del panel de versiones sin escapar (inyección de HTML; el script lo frenaba la CSP), y su ruta de archivo no se revisaba. Probado con un ataque real. | Corregido en v8.5.1: cada entrada se valida al leer (id, ruta, fecha, tipo, número), se escapa al mostrar y `fmtNum` solo acepta números. |
| Info | HTML mutante (mXSS) y políglotas al pegar, como texto de bloque y en la vista compilada (10 cargas conocidas): no corre nada ni queda nada activo. Al pegar HTML, el navegador informa como violación de la CSP cada atributo `on*` o `<base>` que el editor lee en su documento aparte; son intentos bloqueados, no ejecuciones. | Sin hallazgos. Probado en `tests/security.mjs`. |
| Info | Sitio publicado: el `tesela.html` de la rama `gh-pages` es el mismo archivo probado (mismo blob de git) y muestra «versión 8.5». | Verificado. |
| Baja | La página de entrada `index.html` (solo redirige) no tenía CSP. | Corregido: CSP propia con hash de su único script. |
| Info | Integridad de la caché del service worker: no se agregó. Contra un sitio del mismo origen no sirve, porque ese sitio puede reescribir la caché y el service worker; la defensa real es la dirección propia. | Abierto, ver abajo. |
| Info | Token de Google: sigue solo en memoria; el equipo recuerda únicamente el correo de la cuenta, que se borra al desconectar. | Probado en `tests/drive-chrome.mjs`. |

## Abierto y recomendaciones

- **Origen propio para Tesela** (recomendado): publicarla en un dominio aparte (por ejemplo, un proyecto gratuito de Cloudflare Pages `*.pages.dev`, o un dominio propio) y autorizar en Google solo ese origen. Así ningún otro sitio de la cuenta comparte su almacenamiento ni su ID de cliente.
- **CSP y Google**: la CSP se probó con Drive simulado; con Google real puede hacer falta sumar algún dominio si el inicio de sesión o el selector fallan (se vería como «Refused to…» en la consola).
- **`style-src 'unsafe-inline'`**: necesario por los estilos en línea de la interfaz; una inyección de CSS no ejecuta código.
- **GitHub Pages no permite cabeceras propias** (HSTS lo pone github.io; `frame-ancestors` se reemplaza con el bloqueo por código).
