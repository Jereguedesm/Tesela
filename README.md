# Tesela

Editor de textos y proyectos de escritura: novelas, cuentos, ensayos, tesis o cualquier texto largo que se arme por partes. Es un único archivo HTML que funciona sin conexión, en la PC y en el celular: no tiene servidor y no manda datos a ningún lado, salvo a tu propio Google Drive si lo conectás. El texto se escribe en bloques que se reordenan arrastrando, y el texto final se arma solo con ese orden.

## Requisitos

- **En la PC:** Microsoft Edge o Google Chrome. Tesela guarda cada proyecto en una carpeta del disco con la File System Access API. En Brave hay que activar `brave://flags/#file-system-access-api` y reiniciar el navegador.
- **En el celular (o en Firefox y Safari):** cualquier navegador actual; probado sobre todo en Chrome para Android. Como esos navegadores no dejan abrir carpetas, el proyecto se guarda dentro del navegador (IndexedDB), con el mismo formato.
- Nada más. Las librerías van embebidas en `tesela.html`.

## Primeros pasos

1. Abrí Tesela de una de estas formas:
   - **Desde la web:** https://jereguedesm.github.io/Tesela/ (GitHub Pages). Es la forma cómoda en el celular, y se puede instalar como app que funciona sin conexión (en Chrome: menú ⋮ → «Instalar app» o «Agregar a la pantalla principal»).
   - **Como archivo:** descargá `tesela.html` (y la carpeta `dic/` si querés diccionarios) y abrilo con Edge o Chrome.
2. En la pantalla de inicio:
   - **Empezar un proyecto nuevo…:** en la PC pide una carpeta vacía y crea el proyecto ahí; en el celular pide un título y lo crea en el navegador.
   - **Abrir una carpeta…** (solo PC) abre un proyecto existente. Los proyectos recientes aparecen como tarjetas.
   - **Importar un proyecto (.zip)…** abre un proyecto exportado desde otro equipo.
   - **Probar sin guardar** abre un proyecto de ejemplo que vive solo en la pestaña.
3. En la PC, el navegador pide permiso para leer y escribir la carpeta. Al volver a abrir un reciente puede pedirlo de nuevo.

Todo se guarda solo mientras escribís (Ctrl+S fuerza el guardado). El logo vuelve al inicio guardando antes.

## En el celular

- La barra de arriba queda en una fila: ☰ abre el índice (se cierra al tocar la hoja), el selector cambia de vista y **⋯** reúne Leer, Versiones, Exportar, Papelera, Hoja y tipografía, Ayuda, Volver al inicio y Exportar proyecto (.zip).
- Para mover un bloque o un capítulo en el índice: mantenelo apretado un momento y arrastralo.
- **Mapa** y **Tiempo:** un dedo desplaza, dos dedos acercan o alejan. Tocar un nodo abre su ficha; tocar un bloque en Tiempo lo abre.
- El diccionario, la búsqueda y el revisor se abren a pantalla completa. Para buscar sinónimos, seleccioná la palabra y tocá el botón del libro.
- **Pasar un proyecto entre la PC y el celular:** Exportar → **Proyecto completo (.zip)** (o ⋯ → Exportar proyecto) y, en el otro equipo, **Importar un proyecto (.zip)…** en el inicio. En la PC se puede importar en una carpeta o en el navegador. En el celular se puede guardar el .zip o mandarlo directo a Drive con «Compartir…».
- Lo guardado en el navegador queda en ese navegador y en ese teléfono. Tesela pide que no se borre al liberar espacio, pero borrar los datos del sitio lo elimina: conviene exportar el .zip de vez en cuando.

## Google Drive (opcional)

Tesela puede guardar proyectos en tu Google Drive para seguirlos desde cualquier equipo. Es gratis y no hace falta ningún servidor: el navegador habla directo con Drive.

- **Abrir o crear:** en el inicio, **Conectar con Google Drive…** conecta con tu cuenta y lista tus proyectos; después, **Proyecto nuevo en Drive…**. Con un proyecto abierto (de una carpeta o del navegador), el botón de la nube → **Copiar a Drive** lo sube y pasás a trabajar sobre la copia; el original queda como estaba.
- **Dónde queda:** en «Mi unidad», carpeta **Tesela (proyectos)**, con el mismo formato que en el disco (una carpeta por proyecto, `project.json`, `bloques/`, `.versiones/`, `.papelera/`).
- **Qué ve Tesela:** solo lo que crea ella (permiso `drive.file`). No puede leer ni tocar el resto de tu Drive.
- **Sin conexión:** Tesela guarda primero en el equipo y sube unos segundos después. Sin internet seguís escribiendo; el botón de la nube muestra lo pendiente y sube solo cuando vuelve la conexión, también si cerraste la pestaña en el medio.
- **Dos equipos:** cada subida marca qué equipo guardó. Si el proyecto cambió desde otro equipo, Tesela avisa antes de pisar nada: sin cambios propios pendientes, **Cargar los cambios**; con cambios propios, **Traer lo de Drive** (tus cambios quedan como copia en el navegador) o **Subir lo de este equipo** (lo de Drive queda en el historial de versiones de Drive). Las versiones y la papelera se bajan recién cuando se usan.
- **Importar de Drive, siempre como copia:** en el inicio, **Importar un archivo de Drive (como copia)…** abre el selector de Google; se elige un documento de Google, .docx, .md o .txt. Tesela lo lee, arma un proyecto nuevo dentro de Tesela (proyectos) y trabaja sobre esa copia. El original nunca se escribe, renombra, mueve ni borra: la app corta cualquier pedido que no sea de lectura sobre ese archivo, también en sesiones siguientes.
- **Google Docs:** Exportar → **Google Docs** sube el texto final como documento de Google (con los estilos del DOCX) en la carpeta Tesela (proyectos). Va en un solo sentido; la segunda vez pregunta si actualiza el mismo Doc o crea otro. Solo actualiza Docs creados por Tesela al exportar (marcados así en Drive), nunca uno importado ni otro tuyo. Para traer texto de Docs: descargarlo como DOCX y usar Importar.
- **La sesión dura una hora:** cuando vence, lo escrito sigue guardado en el equipo y el botón de la nube pide **Reconectar**.

### Configurar el ID de cliente (una vez, gratis)

Google pide que cada app tenga su propio ID de cliente. Se crea en un proyecto de Google Cloud sin facturación (no pide tarjeta):

1. En https://console.cloud.google.com crear un proyecto (por ejemplo «Tesela»).
2. **APIs y servicios → Biblioteca →** «Google Drive API» → **Habilitar**.
3. **Google Auth Platform → Comenzar:** nombre «Tesela», tu correo de asistencia, público **Externo**.
4. **Público → Usuarios de prueba:** agregar tu cuenta de Gmail (la app queda en modo prueba; Google muestra «Google no verificó esta app» → Continuar).
5. **Acceso a datos → Agregar o quitar permisos:** `.../auth/drive.file`.
6. **Clientes → Crear cliente →** Aplicación web, **Orígenes autorizados de JavaScript:** `https://jereguedesm.github.io` (y el origen desde donde la sirvas, si es otro). Copiar el ID (termina en `.apps.googleusercontent.com`).

7. Para importar archivos de tu Drive (selector de Google): **APIs y servicios → Biblioteca →** «Google Picker API» → **Habilitar**; después **APIs y servicios → Credenciales → Crear credenciales → Clave de API**, restringida a sitios web `https://jereguedesm.github.io/*` y a la API «Google Picker API».

El ID de cliente es público por diseño y va en `BUILT_IN_CLIENT_ID` de `src/ui-drive.js`. La clave de API no se publica en el repositorio (Google recomienda no subir claves): se pega en la app la primera vez que se importa, queda solo en ese navegador y se borra desde el panel de Drive. El número de proyecto que pide el selector se toma del ID de cliente (es su primera parte, antes del guion).


### Mostrar u ocultar Google Drive

Como la conexión con Drive está en modo de prueba (solo entran las cuentas autorizadas en el proyecto de Google Cloud), Tesela no muestra la sección de Drive en un equipo nuevo, para no ofrecer algo que no va a funcionar. Se muestra con «Cómo se guardan tus proyectos → Mostrar Google Drive en este equipo», y aparece sola donde ya se conectó o hay una clave guardada. **Es solo visual, no es un control de seguridad:** cualquiera puede activarla, y lo que impide entrar a Drive es la lista de cuentas autorizadas en Google.

## La carpeta del proyecto

```
mi-proyecto/
├── project.json      orden de capítulos y bloques, títulos, estados, fichas, conexiones, línea de tiempo
├── bloques/
│   └── <id>.md       un archivo Markdown por bloque
├── .versiones/       versiones guardadas (bloque, capítulo, obra) e índice
└── .papelera/        bloques borrados, restaurables
```

Los bloques son Markdown plano: se pueden leer o editar con cualquier editor de texto, y la carpeta se puede sincronizar con Drive, Dropbox o git.

## Cómo funciona

### Bloques, capítulos e índice
- Cada capítulo contiene bloques (una escena, un párrafo largo, una página). En el índice de la izquierda se arrastran bloques y capítulos; el texto final se actualiza al instante.
- Cada bloque tiene título, idioma (para la corrección ortográfica del navegador, el lector y la exportación) y estado: idea, borrador, revisado o final. Un clic en el punto de color cambia el estado; el filtro del índice muestra solo un estado y ◔ resume la obra por estado.
- El índice se oculta con Alt+B y se ensancha arrastrando su borde.

### Vistas (Alt+1 a Alt+5)
1. **Editor:** el bloque actual, con controles al estilo de Substack. Se puede escribir Markdown directo (`**negrita**`, `_cursiva_`, `#` título, `>` cita, `---` separador de escena).
2. **Dividida:** editor y texto final lado a lado.
3. **Texto final:** la obra compilada. Doble clic en un párrafo abre su bloque.
4. **Mapa:** grafo tipo Obsidian de bloques, capítulos y fichas. Las fichas (personaje, lugar, objeto, tema, perspectiva) se enlazan desde el texto con `[[Nombre]]` o `[[Nombre|texto visible]]`, con autocompletado; también se pueden crear conexiones con etiqueta. Renombrar una ficha actualiza las menciones.
5. **Tiempo:** cada bloque puede tener un momento de la historia (fecha, «día 3», «tres años antes», «al día siguiente», «mientras tanto»). Tres modos: **Arcos** (orden de lectura en el eje, saltos temporales y menciones dibujados como arcos), **Dos ejes** (lectura arriba, historia abajo) y **Orden de la historia** (lista editable; arrastrar fija un orden manual).

El ancho de la columna de texto se ajusta arrastrando sus bordes (doble clic vuelve al ancho por defecto). Tema de hoja (blanco, sepia, negro, gris oscuro), tipografía, tamaño e interlineado están en **Aa**.

### Versiones
- **Versiones** guarda y lista versiones de la obra, de un capítulo o del bloque actual (Alt+V). Se pueden comparar por párrafos y palabras y restaurar; antes de restaurar se guarda una versión «Antes de restaurar».
- Automáticas: una de la obra al abrir el proyecto si pasaron más de 20 horas, y una del bloque al dejarlo si se editó durante más de 10 minutos. Reemplazar en toda la obra también guarda una versión de cada bloque tocado.
- Los bloques borrados van a la **Papelera**, desde donde se restauran.

### Copia de seguridad automática
Solo en la PC. El botón de copia, abajo a la derecha, elige una carpeta de destino (conviene otro disco o una carpeta sincronizada). Tesela copia el proyecto entero a `<destino>/<proyecto>/<fecha_hora>/`, con un archivo `copia-completa.txt` que marca que la copia terminó, al abrir, al volver al inicio y cada 30 minutos si hubo cambios. Conserva las últimas 10 copias. Ambos valores se cambian ahí mismo.

### Buscar, revisar y concentrarse
- **Ctrl+F / Ctrl+H:** buscar y reemplazar en toda la obra, con opciones de tildes, mayúsculas, palabra completa y alcance. «Reemplazar todos» muestra una vista previa.
- **Revisor (Alt+R):** sin IA. Marca problemas de raya de diálogo, comillas y espacios, palabras repetidas cerca, abuso de adverbios en -mente o -ly y palabras raras según listas de frecuencia.
- **Modo foco (Ctrl+Shift+F):** pantalla completa, modo máquina de escribir y atenuación del resto del texto. Esc para salir.
- `--` se convierte en raya (—) o guion medio (–) según la preferencia de la hoja; Ctrl+Z lo deshace.

### Lector en voz alta
**Leer** (Alt+L) lee desde el cursor el bloque, el capítulo o la obra, resaltando la frase. Alt+L pausa y retoma, Alt+Shift+L detiene, Alt+, y Alt+. saltan de párrafo. Usa las voces del sistema (speechSynthesis), elige una por idioma y prefiere las locales. Velocidad y tono son configurables.

### Diccionario y sinónimos
Los diccionarios no van dentro del HTML por su tamaño: están en `dic/` (`tesela-dic-es.json.gz`, 2,8 MB, y `tesela-dic-en.json.gz`, 5,4 MB).

1. Abrí el panel de diccionario con Shift+F7, Alt+S, Ctrl+clic derecho sobre una palabra o el botón del libro.
2. La primera vez, si abriste Tesela desde la web, tocá **Descargar del sitio**; si no, elegí la carpeta que los contiene o los dos archivos (en el celular, con el selector de archivos). Quedan guardados en el navegador (IndexedDB) y no hace falta volver a cargarlos.

El de inglés trae definiciones y sinónimos de WordNet. El de español trae sinónimos de OpenThesaurus-es y sentidos del Multilingual Central Repository, con las definiciones de cada sentido en inglés. Fuentes y licencias en [NOTICE.md](NOTICE.md).

### Importar y exportar
- **Importar** trae un DOCX, Markdown o texto plano: corta capítulos por nivel de título y bloques por título siguiente, separador o salto, con vista previa.
- **Exportar** (Alt+E) a:
  - **DOCX** (Word, LibreOffice, Google Docs): obra, capítulo o bloque; tipografía, tamaño, interlineado, página (A4, Carta, A5), márgenes, párrafos con sangría o separados, justificado, portada, capítulos en página nueva y números de página.
  - **PDF**, mediante el diálogo de impresión del navegador.
  - **EPUB 3**, con autor y portada generada o propia. Para Kindle, Send to Kindle acepta EPUB.
  - **Proyecto completo (.zip)**, para pasarlo a otro equipo o guardarlo como copia.

### Atajos

| Atajo | Acción |
|---|---|
| Alt+N / Alt+Shift+N | Nuevo bloque / nuevo capítulo |
| Alt+↑ / Alt+↓ | Bloque anterior / siguiente |
| Alt+Shift+↑ / ↓ | Mover el bloque actual |
| Alt+1 … Alt+5 | Editor / Dividida / Texto final / Mapa / Tiempo |
| Alt+B | Mostrar u ocultar el índice |
| Ctrl+S | Guardar ya |
| Alt+V | Versiones del bloque |
| Alt+E | Exportar |
| Ctrl+F / Ctrl+H | Buscar / reemplazar en toda la obra |
| Alt+R | Revisor |
| Ctrl+Shift+F | Modo foco |
| Alt+L / Alt+Shift+L | Leer o pausar / detener |
| Alt+, / Alt+. | Lector: párrafo anterior / siguiente |
| Shift+F7 o Alt+S | Diccionario de la palabra del cursor |
| `[[` | Enlazar ficha, capítulo o bloque |
| Ctrl+B / Ctrl+I / Ctrl+Shift+S | Negrita / cursiva / tachado |
| Ctrl+K | Enlace |
| Ctrl+Shift+B | Cita |
| Ctrl+Shift+8 / 7 | Lista / lista numerada |
| F1 | Ayuda con todos los atajos |

## Versiones de Tesela

Cada versión tiene su commit y su tag; `tesela.html` es siempre el de ese commit.

- **v1.0:** Bloques de texto dentro de capítulos, reordenables arrastrando; el texto final se arma solo con ese orden. Editor visual con controles al estilo de Substack; cada bloque se guarda como Markdown. Vista «Texto final» compilada, temas de hoja blanco, sepia, negro y gris oscuro, tipografía editable. Proyecto en una carpeta del disco (File System Access API) con autoguardado; idioma por bloque; modo de prueba sin guardar.
- **v1.1:** Ancho de la columna de texto ajustable arrastrando, en Editor y en Texto final (doble clic vuelve al ancho por defecto). Índice lateral ensanchable; arreglo del corrimiento lateral de la vista.
- **v1.2:** La app pasa a llamarse Tesela, con logo propio. Arreglo de la grilla con el índice oculto o la ventana angosta; diseño responsivo.
- **v2.0:** Versiones de bloque, capítulo y obra, manuales y automáticas; comparar por párrafos y palabras; restaurar con copia previa. Exportar a Word (DOCX) y a PDF (por impresión del navegador). Pantalla de inicio rediseñada con proyectos recientes.
- **v3.0:** Vista Mapa (Alt+4): grafo tipo Obsidian de bloques, capítulos y fichas. Fichas de personaje, lugar, objeto, tema y perspectiva; conexiones con etiqueta. Enlaces [[Nombre]] con autocompletado; Ctrl+clic abre la ficha; renombrar actualiza las menciones.
- **v4.0:** Vista Tiempo (Alt+5) con tres modos: Arcos (saltos temporales y menciones dibujados como arcos), Dos ejes (orden de lectura frente a orden de la historia) y Orden de la historia. Momentos por escena, con fechas o expresiones relativas («tres años antes», «al día siguiente»).
- **v5.0:** Lector en voz alta (Alt+L) por bloque, capítulo u obra, con resaltado de la frase que se lee. Voz por idioma (prefiere voces locales), velocidad y tono ajustables.
- **v6.0:** «--» se convierte en raya mientras se escribe. Diccionario y sinónimos sin conexión, en español e inglés (archivos aparte en dic/); panel con Shift+F7 o Alt+S. Exportar a EPUB 3.
- **v8.6:** Google Drive se muestra solo en los equipos donde se activó (o donde ya se usó o hay una clave guardada). Se prende y apaga en «Cómo se guardan tus proyectos».
- **v8.5.1:** Segunda tirada de seguridad, parte 2: historial de versiones validado al leer (corrige una inyección de HTML), CSP en la página de entrada, pruebas de HTML mutante al pegar. Ver SECURITY.md.
- **v8.5:** El aviso «cambió en Drive» aparece solo cuando otro equipo u otra pestaña guardó de verdad (antes saltaba porque Drive cambia solo la versión interna de los archivos). Drive se actualiza 15 s después de la última tecla (máximo 60 s) y al salir de la pestaña; escribir y borrar antes de que suba no cuenta. El equipo recuerda la cuenta de Google: reconectar es un clic sin elegir cuenta, y sin Google se abre la copia del equipo. Contraste AA en botones de peligro y textos tenues. Segunda tirada de seguridad (ver SECURITY.md).
- **v8.4:** Pantalla de inicio rediseñada: acciones agrupadas («En este equipo» y «Google Drive») con botones del estilo de Tesela, una sola lista de proyectos con la etiqueta de dónde vive cada uno (Carpeta, Navegador, Drive), sin el selector de color de hoja (queda en el editor).
- **v8.3:** Auditoría de seguridad: CSP estricta, saneado de project.json, escape del estado del bloque (XSS), límites para .zip/.docx, enlaces solo web y correo, bloqueo dentro de iframes, nombres de Drive y rutas de .zip seguros, borrar la clave de API desde la app. Ver SECURITY.md.
- **v8.2.1:** ID de cliente de Google integrado: Drive funciona sin configurar nada.
- **v8.2:** Importar un archivo de Drive (Doc, DOCX, MD, TXT) siempre como copia, con el original protegido contra escrituras; exportar a Google Docs solo actualiza Docs creados por Tesela. Arreglo: al subir un proyecto con varios bloques a la vez podía crear carpetas `bloques` duplicadas.
- **v8.1:** Proyectos en Google Drive (abrir, crear, copiar el abierto), trabajo sin conexión con subida en segundo plano, aviso de cambios desde otro equipo con opciones para traer o subir, exportación a Google Docs.
- **v8.0:** Funciona en el celular: barra compacta con menú ⋯, índice deslizable, arrastre táctil, Mapa y Tiempo con pellizco y paneles a pantalla completa. Proyectos guardados en el navegador cuando no hay acceso a carpetas, y exportar e importar el proyecto completo como .zip. Se puede abrir desde GitHub Pages e instalar como app sin conexión (manifest y service worker). Diccionarios descargables desde el sitio. El botón de inicio pasa a «Empezar un proyecto nuevo…».
- **v7.0:** Buscar y reemplazar en toda la obra (Ctrl+F, Ctrl+H). Importar DOCX, Markdown o texto plano. Copia de seguridad automática en otra carpeta. Estado por bloque (idea, borrador, revisado, final). Revisor tipográfico y de estilo sin IA (Alt+R). Modo foco (Ctrl+Shift+F). Se suman las fuentes modulares (src/), las pruebas (tests/), las herramientas (tools/) y el script de armado (build.mjs).

## Cómo está armado el código

`tesela.html` se genera a partir de las fuentes con `node build.mjs`, que pega en `src/app.html` los estilos, las librerías y los scripts, y embebe las listas de frecuencia en base64.

```
src/
├── app.html, app.css     plantilla y estilos
├── core.js               almacenamiento (disco y memoria), modelo, persistencia, autoguardado, compilado
├── versions.js           versiones y comparación
├── export.js             DOCX
├── epub.js               EPUB 3
├── graph.js              fichas, conexiones, enlaces [[ ]]
├── timeline.js           momentos de la historia, orden y saltos
├── dict.js               consulta de diccionario y formas base
├── review.js             reglas del revisor
├── importer.js           importación DOCX/MD/TXT
├── drive.js              Google Drive: API REST y sincronización de un proyecto (copia local + cola de subida)
├── app.js                interfaz principal (expone EN.ui y EN.app)
├── ui-*.js               paneles: versiones, exportar, mapa, tiempo, lector, diccionario,
│                         búsqueda, importar, copias, revisor, foco
├── ui-portable.js        celular: proyectos en el navegador, .zip, menú ⋯, instalación como app
├── ui-drive.js           Google Drive: conexión, lista en el inicio, estado, avisos, Google Docs
└── sw.js                 plantilla del service worker (build.mjs lo copia a la raíz con la versión)
index.html, manifest.webmanifest, sw.js, icons/   para GitHub Pages e instalar como app
vendor/
├── editor-lib.min.js     TipTap 3 + tiptap-markdown + markdown-it + ProseMirror + fflate + d3-force
│                         (esbuild desde editor-lib.entry.js)
└── Sortable.min.js       SortableJS 1.15.7 (arrastre)
dic/                      diccionarios y listas de frecuencia
tools/                    build_dicts.py y build_freq.py arman dic/; make_icons.py arma icons/
tests/run.mjs             pruebas con jsdom
tests/mobile.mjs          pruebas en Chrome real con pantalla de teléfono (táctil, sin carpetas)
tests/drive.mjs           sincronización con Drive contra un Drive falso (dos equipos)
tests/drive-chrome.mjs    carpeta (OPFS) y Drive en Chrome real con dos «PC» y un Drive falso
tests/fake-drive.mjs      Drive v3 falso en memoria
tests/security.mjs        seguridad en Chrome real: XSS, CSP, zip bomba, rutas, exportaciones, token y clave
```

Los módulos de `src/` sin DOM (núcleo) se separan de la interfaz, y todos cuelgan del objeto global `EN`.

### Compilar y probar

```bash
node build.mjs                                 # genera tesela.html
npm install --prefix /tmp/deps jsdom           # una vez
node tests/run.mjs /tmp/deps/node_modules      # corre las pruebas
npm install --prefix /tmp/deps2 puppeteer-core @sparticuz/chromium   # una vez
node tests/mobile.mjs /tmp/deps2/node_modules  # pruebas de celular en Chrome real
node tests/drive.mjs                           # sincronización con Drive (sin dependencias)
node tests/drive-chrome.mjs /tmp/deps2/node_modules  # Drive y carpetas en Chrome real
node tests/security.mjs /tmp/deps2/node_modules      # pruebas de seguridad
```

Requiere Node 18 o superior. Las fuentes corresponden a la última versión; las versiones anteriores se conservan solo como HTML armado.

## Decisiones

Las decisiones de diseño, con fecha y motivo, están en [DECISIONES.md](DECISIONES.md). La seguridad, en [SECURITY.md](SECURITY.md).

## Licencia

El código de Tesela es software libre bajo la licencia MIT (ver [LICENSE](LICENSE)). Los diccionarios y listas de frecuencia de `dic/` y las librerías embebidas mantienen sus propias licencias, detalladas en [NOTICE.md](NOTICE.md).
