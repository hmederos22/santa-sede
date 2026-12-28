# ⚜ Santa Sede · la aplicación

La cáscara de la aplicación de la Santa Sede para el móvil (y para el ordenador, si se instala desde Chrome).

Aquí no hay datos ni llaves. La propia Sede abre la aplicación (Ajustes › «La aplicación del móvil» › «Abrir la aplicación») con un enlace que solo dice dónde está; eso se guarda en el aparato. La aplicación habla con la Sede por un puente: una página mínima de la Sede, escondida dentro de la aplicación, que carga con la sesión de Google de Chrome (sin ella no abre nada) y solo atiende a esta aplicación. La interfaz y los datos llegan de la Sede: se guardan en el aparato para abrir al instante y para cuando no hay red, y lo que se hace sin conexión se manda solo al volver.

- `index.html` · la pantalla de arranque.
- `app.js` · el motor: trae la interfaz de la Sede, habla con ella por el puente, guarda lo leído y lleva la bandeja de salida.
- `sw.js` · guarda la cáscara para abrir sin conexión.
- `manifest.webmanifest` e `iconos/` · lo que hace que Android la instale como una aplicación.
