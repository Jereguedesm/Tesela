# Tesela

Editor de novelas de uso personal. Es un único archivo HTML que funciona sin conexión: no instala nada ni manda datos a ningún servidor.

## Cómo abrirla

1. Descargar `tesela.html` y abrirlo con Microsoft Edge o Google Chrome. En Brave hay que activar antes `brave://flags/#file-system-access-api`.
2. Elegir «Empezar una novela nueva…» o «Abrir una carpeta…». Tesela guarda el proyecto en esa carpeta del disco mediante la File System Access API, así que el navegador pide permiso para leerla y escribirla.
3. «Probar sin guardar» abre un proyecto de ejemplo que vive solo en la pestaña.

Formato de la carpeta del proyecto: `project.json` (orden, capítulos, fichas y conexiones), `bloques/<id>.md` (un Markdown por bloque), `.versiones/` y `.papelera/`.

## Diccionarios

Los diccionarios no van dentro del HTML por su tamaño. Están en `dic/`: `tesela-dic-es.json.gz` y `tesela-dic-en.json.gz`.

- Abrir el panel de diccionario (Shift+F7, Alt+S o el botón del libro) y elegir los dos archivos una sola vez: quedan guardados en el navegador.
- Fuentes y licencias en [NOTICE.md](NOTICE.md).

## Versiones

Cada versión tiene su tag (`v1.0` … `v7.0`) y su commit; `tesela.html` es siempre la versión del commit.

- **v1.0:** Bloques de texto dentro de capítulos, reordenables arrastrando; el texto final se arma solo con ese orden. Editor visual con controles al estilo de Substack; cada bloque se guarda como Markdown. Vista «Texto final» compilada, temas de hoja blanco, sepia, negro y gris oscuro, tipografía editable. Proyecto en una carpeta del disco (File System Access API) con autoguardado; idioma por bloque; modo de prueba sin guardar.
- **v1.1:** Ancho de la columna de texto ajustable arrastrando, en Editor y en Texto final (doble clic vuelve al ancho por defecto). Índice lateral ensanchable; arreglo del corrimiento lateral de la vista.
- **v1.2:** La app pasa a llamarse Tesela, con logo propio. Arreglo de la grilla con el índice oculto o la ventana angosta; diseño responsivo.
- **v2.0:** Versiones de bloque, capítulo y obra, manuales y automáticas; comparar por párrafos y palabras; restaurar con copia previa. Exportar a Word (DOCX) y a PDF (por impresión del navegador). Pantalla de inicio rediseñada con proyectos recientes.
- **v3.0:** Vista Mapa (Alt+4): grafo tipo Obsidian de bloques, capítulos y fichas. Fichas de personaje, lugar, objeto, tema y perspectiva; conexiones con etiqueta. Enlaces [[Nombre]] con autocompletado; Ctrl+clic abre la ficha; renombrar actualiza las menciones.
- **v4.0:** Vista Tiempo (Alt+5) con tres modos: Arcos (saltos temporales y menciones dibujados como arcos), Dos ejes (orden de lectura frente a orden de la historia) y Orden de la historia. Momentos por escena, con fechas o expresiones relativas («tres años antes», «al día siguiente»).
- **v5.0:** Lector en voz alta (Alt+L) por bloque, capítulo u obra, con resaltado de la frase que se lee. Voz por idioma (prefiere voces locales), velocidad y tono ajustables.
- **v6.0:** «--» se convierte en raya mientras se escribe. Diccionario y sinónimos sin conexión, en español e inglés (archivos aparte en dic/); panel con Shift+F7 o Alt+S. Exportar a EPUB 3.

## Licencia

El código de Tesela es software libre bajo la licencia MIT (ver [LICENSE](LICENSE)). Los diccionarios y listas de frecuencia de `dic/` y las librerías embebidas mantienen sus propias licencias, detalladas en [NOTICE.md](NOTICE.md).
