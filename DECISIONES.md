# Decisiones de Tesela

Registro de decisiones de diseño: fecha, qué se decidió y por qué. Las anteriores a v8.1 están en el historial de commits.

## 2026-12-29 · v8.1 · Google Drive

- **Sin servidor propio ni almacenamiento en Cloudflare.** El navegador habla directo con la API de Drive. Motivo: todo gratis y sin tarjeta; un servidor con archivos de texto propios pediría login y cuenta de pago para el almacenamiento.
- **Permiso `drive.file`.** Tesela solo ve lo que crea o lo que el usuario elige con el selector de Google. Motivo: mínimo acceso posible al Drive personal.
- **Copia local + cola de subida.** Se escribe en el equipo (IndexedDB) y se sube a los pocos segundos. Motivo: escribir nunca espera a la red, y sin conexión no se pierde nada.
- **Aviso de cambios por la versión de `project.json`.** Cada subida marca `project.json` con el equipo que guardó (appProperties). Si su versión en Drive no es la última que vio este equipo, se avisa y no se sube nada hasta que el usuario elige. Motivo: detectar otro equipo con un solo pedido barato, sin fusionar textos a ciegas.
- **Al traer lo de Drive con cambios propios sin subir, se guarda una copia local** en el navegador. Motivo: nunca descartar texto sin dejar respaldo.
- **Google Docs en un solo sentido** (Tesela → Docs). Motivo: un ida y vuelta automático se rompe cuando se edita en los dos lados.

## 2026-12-30 · v8.2 · Importar sin arruinar el archivo madre

- **Pedido de Jere:** «que Tesela lleve su propia carpeta de archivos en drive y que si importamos otro, Tesela lo copie y trabaje sobre la copia, para nunca poder arruinar el archivo madre».
- **Tesela escribe solo dentro de «Tesela (proyectos)».** Todo archivo importado se lee una vez y se convierte en un proyecto nuevo ahí.
- **El original queda protegido en el código, no solo por convención.** `DriveApi` corta, antes de salir a la red, cualquier pedido que no sea GET sobre un archivo importado (escribir, renombrar, mover, borrar). La lista se guarda en el navegador y se recarga desde `settings.importedFrom` de cada proyecto. Las pruebas comprueban que el original conserva contenido, versión, nombre y carpeta, y que no le llegó ningún pedido de escritura.
- **Exportar a Docs solo actualiza Docs marcados por Tesela** (`appProperties.tesela = export`). Un Doc importado o ajeno nunca se actualiza: se crea uno nuevo.
- **Selector de Google (Picker) para elegir el archivo.** Motivo: con `drive.file` es la única forma de que el usuario le dé acceso a un archivo puntual sin abrir todo el Drive. Requiere una clave de API restringida al sitio; el número de proyecto sale del ID de cliente.
- **El corte en capítulos y bloques usa las opciones por defecto del importador** (capítulos por el nivel de título más alto). Motivo: crear la copia sin pasos extra. Se puede reorganizar después arrastrando, o importar de nuevo.
