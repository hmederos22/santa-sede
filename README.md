# ⚜ Santa Sede · la aplicación

La cáscara de la aplicación de la Santa Sede para el móvil (y para el ordenador, si se instala desde Chrome).

Aquí no hay datos ni llaves. Al emparejar un aparato desde la propia Sede (Ajustes › «La aplicación del móvil»), un enlace le da su llave, que se guarda solo en ese aparato. Desde entonces la interfaz y los datos llegan de la Sede: se guardan en el aparato para abrir al instante y para cuando no hay red, y lo que se hace sin conexión se manda solo al volver.

- `index.html` · la pantalla de arranque.
- `app.js` · el motor: trae la interfaz de la Sede, habla con ella por su puerta, guarda lo leído y lleva la bandeja de salida.
- `sw.js` · guarda la cáscara para abrir sin conexión.
- `manifest.webmanifest` e `iconos/` · lo que hace que Android la instale como una aplicación.
