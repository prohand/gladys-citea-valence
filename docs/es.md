# Citéa Valence

Las próximas salidas de los autobuses **Citéa** (la red de Valence Romans Mobilités, en Valence, Romans y alrededores, Francia) en Gladys: horarios corregidos en tiempo real, retrasos, autobuses cancelados e incidencias.

La integración lee los **datos abiertos** que Valence Romans Mobilités publica en [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ce-jeu-de-donnees-contient-la-liste-des-arrets-des-horaires-et-des-parcours-theoriques-du-reseau-de-transport-urbain-et-interurbain-de-vrm): no se necesita cuenta ni clave de API.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Citéa Valence** y haga clic en **Instalar**.
3. Espere a que el contenedor arranque: la integración aparece en la lista.

En su primer arranque, la integración descarga los horarios de la red (unos diez megabytes). Luego los guarda en su volumen de datos y solo los vuelve a descargar cuando la red publica nuevos horarios (comprobación una vez al día).

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Paradas** (obligatorio): las paradas a seguir, separadas por comas, p. ej. `Pôle Bus, Victor Hugo`. Los acentos y las mayúsculas no importan. El botón **Buscar una parada** da el nombre exacto de una parada a partir de una parte de él. Cuando dos paradas tienen el mismo nombre (hay una parada Libération en Valence y otra en Romans), la búsqueda muestra también su identificador (`1:L_LIB10`): escriba ese identificador para seguir solo una.
- **Líneas**: para conservar solo algunas líneas, p. ej. `C1, C3`. Vacío: todas las líneas.
- **Salidas mostradas**: el número de salidas en la función «Next departures» (5 por defecto).
- **«Autobús cerca» (min)**: el plazo del disparador «Autobús cerca» (5 minutos por defecto).
- **Umbral de retraso (min)**: el retraso a partir del cual se activa el disparador «Autobús con retraso» (5 minutos por defecto).
- **Intervalo de actualización (s)**: la frecuencia de lectura del tiempo real (60 segundos por defecto, 30 como mínimo).

Guarde y haga clic en **Probar la conexión**: el mensaje indica el número de viajes seguidos en tiempo real, el número de autobuses en circulación y las paradas encontradas (o no encontradas).

## Dispositivos

Vaya a la pestaña **Descubrimiento** de la integración para añadir los dispositivos:

- **Un dispositivo por parada seguida** («Citéa Pole Bus»…):
  - **Next departure**: la próxima salida, en minutos;
  - **Next departure line**: su línea y su destino, p. ej. `C1 → Valence Valensolles`;
  - **Next departure delay**: su retraso en minutos (negativo si va adelantado, 0 sin datos en tiempo real);
  - **Following departure** y **Following departure line**: la salida siguiente;
  - **Next departures**: la lista de las próximas salidas, en texto.
- **Citéa network**: el número de **incidencias en curso**, el título de la **última incidencia** y el número de **autobuses en circulación**.

Un autobús cancelado nunca cuenta como próxima salida. La última parada de un viaje no es una salida: un autobús que termina su viaje en la parada no aparece.

## Escenas y paneles

### Disparadores

Todos los disparadores pueden filtrarse por **parada** y por **línea** (número exacto, p. ej. `C1`):

- **Autobús cerca**: un autobús sale de una parada seguida en el número de minutos configurado. Para salir a tiempo: «cuando el C1 salga de Pôle Bus en 5 minutos, hacer parpadear la lámpara de la entrada».
- **Autobús con retraso**: un autobús lleva al menos el retraso configurado.
- **Autobús cancelado**: se cancela una salida de las próximas dos horas.
- **Nueva incidencia**: Citéa publica una nueva incidencia (obras, desvío…). Las incidencias ya en curso al arrancar la integración no se activan.

Cada disparador se activa una sola vez por autobús. La escena recibe las variables **parada**, **línea**, **destino**, **minutos hasta la salida**, **hora de salida**, **hora prevista** y **retraso**; para una incidencia: **línea**, **líneas afectadas**, **título** y **descripción**.

### Acciones

- **Obtener el próximo autobús**: para una parada (y opcionalmente una línea), da los minutos hasta la salida, la línea, el destino, la hora, el retraso y si la hora procede del tiempo real. Ideal para un mensaje matinal: «El próximo C1 sale en 7 minutos». La salida **Autobús encontrado** es falsa cuando no se espera ningún autobús.
- **Obtener las incidencias**: el número y la lista de las incidencias en curso, en toda la red o en una línea.

### Widget

El widget **Próximas salidas** muestra el panel de salidas de una parada (la primera parada seguida, o la elegida en los ajustes del widget): el próximo autobús en grande y luego la lista de salidas con su línea, destino, hora, retraso (en naranja por encima del umbral) y los autobuses cancelados (en rojo). También indica el número de incidencias en curso y la hora de los últimos datos en tiempo real. El botón **Actualizar** vuelve a leer el tiempo real al instante.

## Datos y límites

- Los horarios proceden del conjunto de datos GTFS de Valence Romans Mobilités, el tiempo real de sus flujos GTFS-Realtime. Ambos se publican en el punto de acceso nacional francés a los datos de transporte (transport.data.gouv.fr).
- El tiempo real solo cubre los viajes que la red ya sigue, normalmente la próxima hora. Más allá, se usan los horarios teóricos.
- Si el tiempo real no responde, la integración sigue con los horarios y la pantalla de configuración señala el problema.
- La integración solo usa Internet (sin conexión local) y solo sirve en Francia.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-citea-valence/issues).
