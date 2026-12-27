# Tesela

Editor de textos y proyectos de escritura: novelas, cuentos, ensayos, tesis o cualquier texto largo que se arme por partes. Es un único archivo HTML que funciona sin conexión: no se instala, no tiene servidor y no manda datos a ningún lado. El texto se escribe en bloques que se reordenan arrastrando, y el texto final se arma solo con ese orden.

## Requisitos

- **Navegador:** Microsoft Edge o Google Chrome (escritorio). Tesela guarda en el disco con la File System Access API, que Firefox y Safari no tienen. En Brave hay que activar `brave://flags/#file-system-access-api` y reiniciar el navegador.
- Nada más. Las librerías van embebidas en `tesela.html`.

## Primeros pasos

1. Descargá `tesela.html` (y la carpeta `dic/` si querés diccionarios) y abrilo con Edge o Chrome.
2. En la pantalla de inicio:
   - **Empezar una novela nueva…** (así se llama el botón, sirve para cualquier proyecto) pide una carpeta vacía y crea el proyecto ahí.
   - **Abrir una carpeta…** abre un proyecto existente. Los proyectos recientes aparecen como tarjetas.
   - **Probar sin guardar** abre un proyecto de ejemplo que vive solo en la pestaña.
3. El navegador pide permiso para leer y escribir la carpeta. Al volver a abrir un reciente puede pedirlo de nuevo.

Todo se guarda solo mientras escribís (Ctrl+S fuerza el guardado). El logo vuelve al inicio guardando antes.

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
El botón de copia, abajo a la derecha, elige una carpeta de destino (conviene otro disco o una carpeta sincronizada). Tesela copia el proyecto entero a `<destino>/<proyecto>/<fecha_hora>/`, junto con `copia-completa.txt` (la obra en texto plano), al abrir, al volver al inicio y cada 30 minutos si hubo cambios. Conserva las últimas 10 copias. Ambos valores se cambian ahí mismo.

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
2. La primera vez, elegí los dos archivos o la carpeta que los contiene. Quedan guardados en el navegador (IndexedDB) y no hace falta volver a cargarlos.

El de inglés trae definiciones y sinónimos de WordNet. El de español trae sinónimos de OpenThesaurus-es y sentidos del Multilingual Central Repository, con las definiciones de cada sentido en inglés. Fuentes y licencias en [NOTICE.md](NOTICE.md).

### Importar y exportar
- **Importar** trae un DOCX, Markdown o texto plano: corta capítulos por nivel de título y bloques por título siguiente, separador o salto, con vista previa.
- **Exportar** (Alt+E) a:
  - **DOCX** (Word, LibreOffice, Google Docs): obra, capítulo o bloque; tipografía, tamaño, interlineado, página (A4, Carta, A5), márgenes, párrafos con sangría o separados, justificado, portada, capítulos en página nueva y números de página.
  - **PDF**, mediante el diálogo de impresión del navegador.
  - **EPUB 3**, con autor y portada generada o propia. Para Kindle, Send to Kindle acepta EPUB.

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
├── app.js                interfaz principal (expone EN.ui y EN.app)
└── ui-*.js               paneles: versiones, exportar, mapa, tiempo, lector, diccionario,
                          búsqueda, importar, copias, revisor, foco
vendor/
├── editor-lib.min.js     TipTap 3 + tiptap-markdown + markdown-it + ProseMirror + fflate + d3-force
│                         (esbuild desde editor-lib.entry.js)
└── Sortable.min.js       SortableJS 1.15.7 (arrastre)
dic/                      diccionarios y listas de frecuencia
tools/                    build_dicts.py y build_freq.py: arman dic/ a partir de las fuentes originales
tests/run.mjs             pruebas con jsdom
```

Los módulos de `src/` sin DOM (núcleo) se separan de la interfaz, y todos cuelgan del objeto global `EN`.

### Compilar y probar

```bash
node build.mjs                                 # genera tesela.html
npm install --prefix /tmp/deps jsdom           # una vez
node tests/run.mjs /tmp/deps/node_modules      # corre las pruebas
```

Requiere Node 18 o superior. Las fuentes corresponden al estado de v7.0; las versiones anteriores se conservan solo como HTML armado.

## Licencia

El código de Tesela es software libre bajo la licencia MIT (ver [LICENSE](LICENSE)). Los diccionarios y listas de frecuencia de `dic/` y las librerías embebidas mantienen sus propias licencias, detalladas en [NOTICE.md](NOTICE.md).
