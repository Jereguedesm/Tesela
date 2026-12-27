# Avisos y licencias de terceros

El código propio de Tesela se distribuye bajo la licencia MIT (ver [LICENSE](LICENSE)). Los datos y librerías de terceros incluidos mantienen sus propias licencias:

## Librerías embebidas en tesela.html

- **SortableJS 1.15.7** (arrastre), MIT, © All contributors to SortableJS. Texto en `licenses/SortableJS-MIT.txt`.
- **TipTap 3, tiptap-markdown, markdown-it, ProseMirror, fflate y d3-force**, MIT o ISC, embebidos en el HTML como un solo paquete; los avisos de cada uno van dentro del archivo.

## Diccionarios (dic/)

`tesela-dic-en.json.gz` deriva de:

- **WordNet 3.0**, © 2006 Princeton University, licencia WordNet (permite usar, copiar, modificar y distribuir sin cargo, siempre que el aviso de copyright, las declaraciones y el descargo acompañen todas las copias, incluidas las modificadas). Texto en `licenses/WordNet-3.0.txt`.

`tesela-dic-es.json.gz` deriva de:

- **OpenThesaurus-es** (tesauro en español de LibreOffice), LGPL 2.1: sinónimos. La LGPL exige acompañar el texto de la licencia (`licenses/LGPL-2.1.txt`), indicar que el archivo es una versión modificada y dar acceso a la forma de la que se deriva: el original es `th_es_v2.dat` del diccionario español de LibreOffice, y `tools/build_dicts.py` documenta la transformación.
- **Multilingual Central Repository 3.0** (Gonzalez-Agirre, Laparra y Rigau, 2012), vía Open Multilingual Wordnet 1.4, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/): palabras en español por sentido. Exige atribución, enlace a la licencia e indicar cambios: se reorganizaron los datos en el formato de Tesela.
- **WordNet 3.0**: glosas en inglés de cada sentido (misma licencia que arriba).

## Listas de frecuencia (dic/tesela-freq-*.txt.gz, embebidas en tesela.html)

- **FrequencyWords** de Hermit Dave (listas de 50 mil palabras en español e inglés, derivadas de subtítulos de OpenSubtitles). El código del proyecto es MIT (`licenses/FrequencyWords-MIT.txt`) y las listas son CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Exige atribución, enlace a la licencia, indicar cambios (se recortaron y comprimieron) y que las listas derivadas se compartan bajo la misma licencia: los archivos `tesela-freq-*` quedan bajo CC BY-SA 4.0.

El texto de la licencia WordNet en `licenses/WordNet-3.0.txt` es una transcripción del aviso oficial de Princeton.
