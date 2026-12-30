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

## 2026-12-30 · v8.2.2 (no publicada) · Clave de API

- **La clave de API del selector de Google no se sube al repositorio.** Decisión de Jere: «Si Google no recomienda publicar la clave, prefiero no hacerlo». Se pega en la app, queda en ese navegador y se puede borrar desde el panel de Drive.

## 2026-12-30 · v8.3 · Auditoría de seguridad

- **Pedido de Jere:** «Hacé una run de tests de seguridad intensos, buscá amenazas/debilidades/puntos de fallo y corregilos».
- **CSP en el HTML con hashes de los scripts** en lugar de `'unsafe-inline'`. Motivo: es la defensa que más reduce el daño de cualquier inyección futura, y GitHub Pages no deja poner cabeceras.
- **project.json se trata como dato hostil** (puede venir de un .zip, de Drive o de un editor de texto): se sanea al abrir y lo que se muestra se escapa.
- **Límites a los comprimidos**: 64 MB de entrada, 128 MB descomprimido, 20.000 archivos. Motivo: una novela entera con versiones ocupa unos pocos MB; los límites dejan mucho margen y frenan los archivos «bomba».
- **Origen compartido con otros sitios de jereguedesm.github.io: queda abierto.** Moverlo a un origen propio necesita una acción de Jere; ver SECURITY.md.

## 2026-12-30 · v8.5 · Aviso de Drive, guardado más lento y sesión recordada

- **Pedido de Jere:** «Cuando escribo algo, espero, y lo borro luego; sale este cartel de desincronización con Drive [...] No debería saltar una alerta de desincronización tan fácilmente. Podrías ralentizar el guardado automático».
- **Causa:** el aviso comparaba la `version` de `project.json` en Drive. Drive la sube solo, por procesos internos, sin que nadie guarde; como la marca de equipo seguía siendo la propia, el cartel decía «otra pestaña de este equipo». Reproducido en `tests/drive.mjs` (sección 14): con el código anterior fallan 8 de las 13 pruebas nuevas.
- **Ahora cada subida deja una marca propia** (`appProperties.save`, aleatoria, y `at`). Solo hay aviso si la marca en Drive no es la última que subió o vio este equipo. Una copia vieja de Tesela que guarde igual se detecta porque cambia `at`. El estado de v8.4 se descarta al actualizar, sin aviso falso.
- **Drive espera 15 s desde la última tecla y sube como mucho a los 60 s** (antes 3 s y 15 s); el equipo guarda al instante como siempre. Al ocultar o cerrar la pestaña se sube lo pendiente. Si el texto vuelve a ser igual a lo que está en Drive, no se sube nada (se compara un hash).
- **Pedido de Jere:** «¿no podemos mantener la sesión iniciada un tiempo o hacer que recuerde el equipo?».
- **Sin servidor, Google no da «refresh token»** y pide un clic para cada token nuevo (documentación de Google Identity Services, modelo de token). No se agrega servidor: costaría mantenimiento y guardar un secreto.
- **Se recuerda solo el correo de la cuenta** (para `login_hint`, que según Google se salta el selector de cuentas). El permiso ya dado queda registrado en Google por cuenta y aplicación, así que el clic de reconexión no vuelve a pedirlo. El correo se obtiene con `about` de Drive, sin pedir permisos nuevos.
- **El token sigue solo en memoria**, no en localStorage ni sessionStorage. Motivo: el sitio comparte origen con Polychess y Cuerda; un fallo en cualquiera de los tres podría leer lo guardado. El ahorro (no reconectar al recargar la misma pestaña) no compensa.
- **Sin Google, el proyecto de Drive se abre desde la copia del equipo** y lo escrito sube al reconectar.
- **Contraste:** botón de peligro rojo con texto blanco y textos tenues oscurecidos en los temas blanco y sepia, para cumplir WCAG AA (4,5:1). `tests/contrast.mjs` lo mide en los cuatro temas.

## 2026-12-30 · v8.6 · Drive solo en los equipos propios

- **Pedido de Jere:** «Hay manera de que el selector de conectar drive solo se visualice si entro desde mis dispositivos? para no mostrarles una opción que en realidad no está disponible».
- **Oculto por defecto; se activa por equipo** (interruptor en «Cómo se guardan tus proyectos», guardado en el navegador). Se activa solo donde ya hubo conexión, cuenta recordada, clave o ID de cliente guardados, o proyectos de Drive en el equipo. Apagado a mano manda sobre todo eso. Motivo: no romper nada en los equipos donde ya funciona.
- **Es solo visual.** No hay forma de saber desde el navegador, sin servidor, si un equipo es «de Jere»; el control real es la lista de cuentas de prueba en Google Cloud.
- **Ocultarlo no borra nada:** ni los proyectos de Drive en el equipo ni la cuenta recordada. Si hay cambios sin subir, se avisa.
