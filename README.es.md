<div align="center">

<img src="docs/img/logo.png" width="112" alt="Aurora RIG">

# Aurora RIG

[🇧🇷 Português](README.md) · [🇺🇸 English](README.en.md) · 🇪🇸 **Español** · [🇮🇹 Italiano](README.it.md)

**Editor gratuito para las pedaleras CUVAVE / M-VAVE CUBE Baby.**<br>
Ajusta las perillas en vivo, arma la pedalera en la pantalla, cambia de tono con el teclado en el escenario
y graba tus propios gabinetes (IR), todo por el cable USB.

[![Descargar para Windows](https://img.shields.io/badge/Descargar-Windows-2b2f36?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![Descargar para macOS](https://img.shields.io/badge/Descargar-macOS-2b2f36?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![Descargar para Linux](https://img.shields.io/badge/Descargar-Linux-2b2f36?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)

[![Versión](https://img.shields.io/github/v/release/lucasrmonteiro07/aurora-rig?label=versi%C3%B3n&color=4af0b0)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-4af0b0)](LICENSE)

<img src="docs/img/es/editor.png" alt="Editor de Aurora RIG con las perillas de la CUBE Baby" width="900">

</div>

## Qué hace

El CubeSuite oficial graba presets. Aurora RIG hace eso y convierte la CUBE Baby en un rig que armas y tocas
desde la pantalla:

| | |
|---|---|
| **Editor en vivo** | Las 10 perillas y los 3 footswitches en la pantalla: un toque enciende o apaga el bloque, y mantenerlo pulsado lo cambia solo mientras lo pulsas. Cada cambio suena en el pedal al instante, antes de guardar. La app se conecta sola cuando se enciende el pedal y reconoce la versión (Guitarra, Bajo o Acústica) por el propio pedal. |
| **Pedalera** | Arrastra un drive, una modulación y un eco a la tabla y elige el gabinete: el conjunto se convierte en el preset. La tabla sigue el orden de la señal (prepara, crea el sonido, agrega espacio). Al elegir, cada pedal muestra lo que hace y los valores que pone en las perillas, y cada gabinete muestra la curva y el sonido en palabras. |
| **Clásicos** | 66 pedales con visual propio (30 de guitarra, 23 de bajo y 13 de acústica) que acercan el tono a un sonido famoso, con **Comparar** antes y después, una pista de cuándo usar cada tipo de drive, búsqueda y favoritos. |
| **Escenario** | Escenas para cambiar de tono con un clic o con las teclas que elijas, sin pisar el pedal. Una **pedalera MIDI de pie** conectada a la computadora (USB o Bluetooth) también cambia las escenas, pasa a la siguiente y enciende el CLICK y el PAD: Program 1, 2, 3… ya llaman a las escenas 1, 2, 3, y cualquier footswitch (Program Change, CC o nota) se puede enseñar. También sirven los controladores que imitan un teclado. El **repertorio** guarda las canciones del culto o del show, cada una con sus escenas, tempo, compás y tono: al cambiar de canción, el CLICK y el PAD cambian juntos. |
| **Biblioteca** | 84 tonos listos en 16 estilos (jazz, blues, MPB y bossa, worship, sertanejo, funk, metal…) y los tuyos, con búsqueda, favoritos y exportación a archivo. Cada tono se convierte en un **código corto** para mandar por mensaje; quien lo recibe lo pega en la Biblioteca. Las 9 **guías de tono** (worship del limpio al drive, rock de sustain, Marshall con boost de medios, clean de los años 80, blues texano, grunge, delay con puntillo, country y metal) traen la pista, la pastilla y el orden de los pedales, muestran lo que la CUBE ya hace y arman la misma cadena en la Pedalera con un clic. Para la acústica, **Acústicas famosas** trae 13 guías, una por cada guitarra acústica conocida (estilo Martin, Taylor, Gibson, Yamaha, Takamine, Ovation, clásica de nailon y viola caipira). |
| **Gabinetes (IR)** | Cambia la IR de los gabinetes 1 a 8 por un `.wav` tuyo o por una de las 22 cajas de la base (12 de guitarra y 10 de bajo, dibujadas en 3D), ajustando el micrófono (distancia, posición en el cono y ambiente). En Acústica, la base pasa a ser la **Base de guitarras acústicas**: 13 cuerpos de guitarras acústicas conocidas. Escucha en el pedal antes de grabar; el original queda guardado. **Capturar tu gabinete**: con un micrófono frente a tu amplificador, la app toca un barrido y convierte la respuesta en una IR. **Usar captura NAM** (función en prueba): abre un archivo `.nam` y la app convierte su timbre en un gabinete y, en Guitarra, sugiere el ampli y el GAIN más cercanos. Es una aproximación: la distorsión sigue siendo la de la CUBE. |
| **Ensayo** | Siete pedales en la pantalla: el afinador (guitarra, acústica y bajo de 4, 5 y 6 cuerdas) escucha la entrada de audio del pedal y muestra el nivel de la señal, con aviso de CLIP; el metrónomo tiene perilla de tempo, tap, compases y un footswitch CLICK en el Escenario; la grabadora guarda dos tomas (A y B) del sonido del pedal para comparar tonos sin parar y descargarlas en WAV; la práctica toca una canción de la computadora más lenta sin cambiar el tono, repitiendo un tramo A–B; el **pad** toca un fondo de teclado en los 12 tonos (sonidos Cálido, Etéreo, Cuerdas y Órgano suave; acorde abierto, mayor, menor o sus2), con brillo, espacio, shimmer y movimiento, cambiando de tono sin cortes y con un footswitch PAD en el Escenario; puede salir por la computadora o por el propio pedal (USB), junto con la guitarra en los audífonos y en la mesa, y así pasa por el delay y el reverb del pedal. El **looper** graba capas de 1, 2, 4 u 8 compases al tempo del metrónomo. En el metrónomo, **Delay a tempo** ajusta el TIME del delay de la Guitarra según el tempo (negra, corchea con puntillo…), después de una calibración de oído. En la práctica, **Quiero este sonido** escucha el tramo de la canción y sugiere gabinete, EQ y drive como punto de partida. El **pitch** (función en prueba) crea en la computadora una nota más alta o más baja, de dos octavas abajo a dos arriba, fija o solo mientras la mantienes pulsada (Whammy), y la devuelve por el USB del pedal junto con el sonido original. |
| **Respaldo** | El banco del pedal se guarda al conectar y antes de cada grabación. Deshacer y rehacer en las ediciones de los presets. |
| **Versión nueva** | La app revisa una vez al día si salió una versión nueva en GitHub y avisa (solo lee la página de versiones; no envía nada). |
| **Android** | La misma pantalla abre en el Chrome de Android en [lucasrmonteiro07.github.io/aurora-rig](https://lucasrmonteiro07.github.io/aurora-rig/) y se puede instalar como app (menú → Instalar app). Conecta el pedal con un cable USB-C OTG. iPhone y iPad no sirven: Safari no tiene Web MIDI. |
| **Idiomas** | Português, English, Español e Italiano: elige en la esquina de arriba (PT, EN, ES, IT). La primera vez, la app usa el idioma del sistema. |
| **Diagnóstico** | En la pestaña Log MIDI, **Copiar diagnóstico** reúne la versión de la app, el sistema, el pedal y los últimos mensajes para pegarlos en un reporte de problema (no incluye tus tonos). |

Sirve en las tres versiones de la CUBE Baby: **Guitarra**, **Bajo** y **Acústica (AC)**. Con el pedal conectado, la app elige la versión sola y bloquea el selector en ella; sin el pedal, el selector de arriba cambia todo el panel
(perillas, colores, pedales, tonos y afinaciones). Sin el pedal, el botón **Simular** te deja conocer todo.

<table>
<tr>
<td width="50%"><img src="docs/img/es/pedaleira.png" alt="Pestaña Pedalera"><br><b>Pedalera:</b> los clásicos en la tabla se convierten en el preset, en vivo.</td>
<td width="50%"><img src="docs/img/es/gabinetes.png" alt="Pestaña Gabinetes"><br><b>Gabinetes:</b> 22 cajas para escuchar y grabar en el pedal.</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/es/biblioteca.png" alt="Pestaña Biblioteca con las guías de tono"><br><b>Guías de tono:</b> la receta completa y la cadena armada en la Pedalera con un clic.</td>
<td width="50%"><img src="docs/img/es/palco.png" alt="Pestaña Escenario"><br><b>Escenario:</b> cada footswitch es una escena; CLICK y PAD encienden el metrónomo y el pad.</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/img/es/celular.png" alt="Pantalla del celular con los pedales en filas, un pedal abierto y AURORA PITCH" width="760"><br><b>En el celular:</b> los pedales en filas que se abren al tocarlas, con presets y navegación abajo.</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/img/es/ensaio.png" alt="Pestaña Ensayo con afinador, metrónomo, grabadora, looper, práctica, pad y pitch" width="520"><br><b>Ensayo:</b> afinador, metrónomo, grabadora A/B, looper, práctica con canciones, pad de ambiente y pitch (función en prueba).</td>
</tr>
</table>

## Instalar

Descarga el archivo de tu sistema en **[Releases](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)**.

<details open>
<summary><b>Windows 10 y 11</b></summary>

1. Descarga `AuroraRIG.exe`.
2. Ábrelo. La app usa Microsoft Edge WebView2, que ya viene con Windows.

Si Windows muestra "Windows protegió su PC", haz clic en **Más información → Ejecutar de todas formas**
(la app no tiene firma de pago de Microsoft).

</details>

<details>
<summary><b>macOS 11 o más nuevo</b></summary>

1. Descarga `AuroraRIG-macOS-AppleSilicon.zip` (Macs M1, M2, M3…) o `AuroraRIG-macOS-Intel.zip`.
2. Descomprime y arrastra **AuroraRIG** a **Aplicaciones**.
3. Ten instalado **Google Chrome**, **Microsoft Edge** o **Brave**. La app abre en una ventana propia de uno
   de ellos, porque Safari no tiene el Web MIDI que usa el pedal.

La primera vez macOS lo bloquea, porque la app no está firmada por Apple. Abre **Ajustes del Sistema →
Privacidad y seguridad** y haz clic en **Abrir de todas formas**. Si aparece "está dañada", ejecuta en la Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/AuroraRIG.app
```

</details>

<details>
<summary><b>Linux</b></summary>

1. Descarga `AuroraRIG-Linux-x64.tar.gz` (la mayoría de los PCs) o `AuroraRIG-Linux-arm64.tar.gz`.
2. Descomprime y ejecuta el instalador, que crea el acceso directo en el menú (sin sudo):

   ```sh
   tar xzf AuroraRIG-Linux-x64.tar.gz
   ./AuroraRIG/instalar.sh
   ```

3. Ten instalado **Google Chrome**, **Chromium**, **Microsoft Edge** o **Brave**. Para usar otro:
   `AURORA_NAVEGADOR=/ruta/del/navegador aurora-rig`.

Para quitarlo: `./AuroraRIG/desinstalar.sh` (tus tonos siguen en `~/.config/AuroraRIG`).

</details>

## Primeros pasos

1. Cierra el CubeSuite y otros programas que usen el MIDI del pedal.
2. Conecta la CUBE Baby al USB, abre Aurora RIG y haz clic en **Conectar**. La app reconoce la versión del pedal y,
   las próximas veces, se conecta sola al abrir y al enchufar el cable.
   En macOS y Linux el navegador pide permiso para los dispositivos MIDI: acepta.
3. Mueve las perillas: el sonido cambia al instante, pero se pierde al apagar el pedal.
4. ¿Te gustó? **Guardar en el pedal** graba los presets A, B y C (antes la app guarda un respaldo).
5. En la pestaña **Respaldo**, haz clic en **Respaldo completo** y guarda el archivo: son tus presets y los 8 gabinetes.

> **Antes de cambiar la primera IR:** en la pestaña **Gabinetes**, haz clic en **Leer los 8 del pedal** y luego en
> **Respaldo y fábrica → Descargar los originales**. Así los gabinetes de fábrica quedan en un archivo tuyo, además de en la app.

| Atajo | Windows y Linux | macOS |
|---|---|---|
| Guardar en el pedal | <kbd>Ctrl</kbd>+<kbd>S</kbd> | <kbd>⌘</kbd>+<kbd>S</kbd> |
| Deshacer / rehacer | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | <kbd>⌘</kbd>+<kbd>Z</kbd> / <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>Z</kbd> |
| Cambiar de preset en el editor | <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> |
| Pasar de escena en el Escenario | <kbd>Page Up</kbd> / <kbd>Page Down</kbd> | <kbd>Page Up</kbd> / <kbd>Page Down</kbd> |
| Llamar una escena con el pie | Program Change 1, 2, 3… de la pedalera MIDI | igual |

## Problemas comunes

<details>
<summary><b>El pedal no se conecta</b></summary>

- Cierra el CubeSuite: solo un programa a la vez usa el MIDI del pedal.
- Cambia el cable: muchos cables USB solo cargan y no pasan datos.
- En macOS y Linux, comprueba que la app se abrió en Chrome, Edge, Brave o Chromium. Si rechazaste la solicitud de MIDI,
  habilita el MIDI en los permisos del sitio, desde el menú de la ventana de la app.
- Si se queda parado en "Conectando…", desenchufa el cable, vuelve a enchufarlo y haz clic en **Conectar** otra vez.

</details>

<details>
<summary><b>Cambié el sonido y desapareció al apagar el pedal</b></summary>

Mover las perillas solo suena en vivo. Para que quede en el pedal, haz clic en **Guardar en el pedal**. El Escenario también solo suena en vivo:
las escenas quedan en la app.

</details>

<details>
<summary><b>¿Se puede cambiar de preset (A, B, C) desde la computadora?</b></summary>

No: el pedal ignora ese comando por USB. El Escenario lo resuelve mandando el tono completo en vivo al preset
en el que está el pedal.

</details>

<details>
<summary><b>¿Cómo cambio de escena con una pedalera MIDI de pie?</b></summary>

Conecta la pedalera a la computadora (USB o Bluetooth) y, en el **Escenario**, haz clic en **Pedal MIDI** y elige su nombre.
Pisa un footswitch: la app muestra lo que recibió. Sin configurar nada, Program 1, 2, 3… llaman a las escenas 1, 2, 3.
Para otras funciones, haz clic en **Aprender** junto a Escena siguiente, Escena anterior, CLICK o PAD y pisa el footswitch.
Para darle otro footswitch a una escena: **Editar escenas → Pedal MIDI**. Los footswitches que mandan CC deben estar en modo
momentáneo. La pedalera no habla con la CUBE: habla con la app, que manda el tono de la escena al pedal.

</details>

<details>
<summary><b>¿Cómo mando un tono a otra persona?</b></summary>

En la **Biblioteca**, haz clic en el botón de compartir de la tarjeta (o, en el Editor, **Preset → Compartir**). La app copia
un mensaje con un código que empieza con `aurora-rig:`. Pégalo en una conversación. Quien lo recibe hace clic en **Pegar código** en la
Biblioteca y pega el mensaje completo. El código lleva las 10 perillas y los 3 bloques; los gabinetes (IR) cambiados no van incluidos.

</details>

<details>
<summary><b>¿Cómo hago que el pad salga junto con la guitarra?</b></summary>

En la pestaña **Ensayo**, en el pad, elige **Salida → Pedal (USB-Audio)**. El pad pasa a salir por los audífonos y por la salida del pedal,
junto con la guitarra, y el delay y el reverb del pedal también afectan al pad. Deja el **Espacio** del pad bajo para no
sumar dos reverbs, y usa el **Shimmer**, que el pedal no tiene. Si el pedal no aparece en la lista, enciende el afinador una
vez: el sistema solo muestra los nombres de las salidas después de liberar el audio.

</details>

<details>
<summary><b>¿Aurora RIG mejora el hardware del pedal?</b></summary>

No. El pre de la entrada, los convertidores (AD/DA) y el rango dinámico son piezas de la placa y del firmware de fábrica,
y ningún programa por USB cambia eso. El ruido y el headroom siguen igual.

La app solo toca lo que el pedal deja cambiar: los valores de las perillas, los presets A, B y C y los 8 gabinetes (IR).
Ahí es donde se puede ganar sonido de verdad: tonos mejor ajustados y, sobre todo, mejores gabinetes, que pesan
mucho en el resultado. O sea, saca más del pedal que ya tienes; no lo convierte en otro.

</details>

<details>
<summary><b>¿Dónde quedan mis tonos?</b></summary>

En tu computadora: `%LOCALAPPDATA%\AuroraRIG` (Windows), `~/Library/Application Support/AuroraRIG` (macOS) o
`~/.config/AuroraRIG` (Linux). Para llevarlos a otra computadora, usa la sección **Datos de la app** en la pestaña **Respaldo**.

</details>

## Qué se ha probado

| | Situación |
|---|---|
| Leer y guardar presets, editar en vivo | Probado en un pedal real (versión Guitarra) |
| Bajo (CUBE Baby Bass) | Probado en un pedal real: reconocimiento por el chip, lectura de los presets y de los 8 gabinetes. El sonido de cada perilla aún no se ha comprobado de oído |
| Rangos de las perillas de la Acústica | Vienen del CubeSuite oficial y de otro editor; aún sin prueba en un pedal de esta versión |
| Grabar gabinetes (IR) | Probado en modo Simular y con un pedal de mentira en las pruebas automáticas. Haz el respaldo antes |
| Grabar IR en Bajo y Acústica | Habilitado con aviso: en el Bajo los gabinetes ya se leyeron en un pedal real, pero grabar aún no se ha probado |
| Tablet | Diseño comprobado en el navegador en 768×1024, 1024×768 y 1180×820; aún sin prueba en una tablet real |
| Pad saliendo por el pedal (USB) | Probado en un pedal real (versión Guitarra): el delay y el reverb del pedal afectan al pad |
| Grabadora A/B y micrófono de los gabinetes | Probados en el navegador con entrada de audio simulada; aún sin prueba con el pedal conectado |
| Pedalera MIDI de pie | Probada con una pedalera simulada en el navegador; aún sin prueba con una pedalera real |
| Medidor de entrada | Probado con una señal generada en el navegador; aún sin prueba con la guitarra en el pedal |
| Linux | Probado con Google Chrome |
| macOS | Compila y empaqueta; aún sin prueba en una Mac |
| Repertorio, looper y "Quiero este sonido" | Probados en el navegador (modo Simular, audio generado); aún sin prueba con el pedal conectado |
| Delay a tempo | La calibración se probó en modo Simular; aún falta calibrar en un pedal real |
| Capturar el gabinete | Cálculo probado en las pruebas automáticas (barrido grabado y recuperado); aún sin prueba con micrófono y amplificador |
| Captura NAM | **Función en prueba:** la lectura de los archivos se comparó con la biblioteca oficial de NAM, y escuchar y grabar se probaron en modo Simular; el sonido aún no se ha probado con el pedal conectado |
| Pitch | **Función en prueba:** comprobado en el navegador con guitarra generada por la computadora; la latencia y el sonido aún no se han probado con el pedal conectado |
| Android | Diseño de celular comprobado en el navegador en 360 y 390 px; aún sin prueba en un celular |

¿Probaste en algo que no está aquí? Cuéntalo en un [issue](https://github.com/lucasrmonteiro07/aurora-rig/issues).

## Cómo funciona

```mermaid
flowchart LR
  A[Aurora RIG] -->|sirve la interfaz integrada| B[Ventana: WebView2 en Windows,<br>Chrome/Edge en macOS y Linux]
  B -->|Web MIDI + SysEx| C((CUBE Baby))
  C -->|audio USB: afinador y grabadora| B
  B -->|audio USB: pad| C
  B -->|localStorage| D[(Tonos, pedalera, respaldos)]
```

Un ejecutable pequeño en Go sirve la interfaz en `127.0.0.1:47821` y la abre en una ventana. La interfaz habla con el
pedal por Web MIDI con SysEx. Nada sale de la computadora.

- **`main.go`**: el servidor local. Solo atiende la dirección de la propia app (protege contra DNS rebinding) y manda una
  política de contenido que solo deja ejecutar los scripts de la app.
- **`main_windows.go`**: la ventana WebView2, sin barra de título.
- **`main_unix.go`** (macOS y Linux): encuentra Chrome, Edge, Brave, Chromium o Vivaldi, abre la app en una ventana propia
  con un perfil separado y termina cuando ella se cierra.
- **`web/`**: la interfaz completa en HTML, CSS y JavaScript puro, sin paso de build.

<details>
<summary><b>Protocolo y mapa de las perillas</b></summary>

Los mensajes son SysEx: `F0 <7 bits( 00 59 tipo tamaño contenido checksum )> F7`. El banco de presets tiene 48 bytes
(16 por preset) en la memoria 5, y cada perilla también tiene una dirección en vivo. La posición de la perilla en el panel define el byte:

| posición | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| byte | 5 | 9 | 3 | 7 | 4 | 6 | 8 | 2 | 1 | 0 |
| Guitarra | VOLUME | IR CAB | REVERB | MIX | FB | TIME | MOD | TONE | GAIN | TYPE |
| Bajo | VOLUME | IR CAB | TIME | SPACE | MOD | COMP | BASS | MID | TREB | BOOST |
| Acústica | VOLUME | IR CAB | TIME | SPACE | MOD | ANTI FB | COMP | BASS | MID | TREB |

Los bytes 10, 11 y 12 son los footswitches. En la Acústica, la dirección de los gabinetes fue confirmada por otro proyecto de la
comunidad, no por nosotros.

</details>

<details>
<summary><b>Formato de los gabinetes (IR)</b></summary>

Cada gabinete es un sector de 4096 bytes en la flash (memoria 0, a partir de `0x69000`): 4 bytes de presencia, la distancia
del micrófono en float32 (la app la limita a 5–95%, porque en uno de los extremos el sonido desaparece) y 512 muestras float32 a 48 kHz.

Al importar un `.wav`, la app remuestrea a 48 kHz (sinc con ventana), recorta el silencio del inicio, elige el canal,
puede convertir a fase mínima (pone el cuerpo de una IR larga dentro de los 10,7 ms), suaviza el corte y normaliza el pico.
Los WAV de 32 bits, estéreo y de 44,1 kHz se leen bien.

**Escuchar en el pedal** toca la IR en la RAM, sin grabar. **Grabar** comprueba el chip y la dirección de los gabinetes que el propio
pedal informa, lee lo que hay (y avisa si cambió fuera de la app), borra el sector, graba solo los bytes necesarios,
lee todo de vuelta y comprueba byte a byte. **De fábrica (CubeSuite)…** vuelve a grabar los originales a partir de los archivos de la
carpeta `bin` del CubeSuite.

Las 22 cajas de la base se generan en la app a partir de la curva de respuesta típica de cada una. Son aproximaciones, no
grabaciones de los gabinetes originales.

</details>

## Desarrollar

Requisitos: **Go 1.27+** y **Node 20+** (solo para las pruebas).

```sh
npm test                    # protocolo, IR, MIDI (con un pedal de mentira), afinador, grabadora, pad y códigos de tono
go test ./...               # servidor local
go run tools/empacotar.go   # genera en dist/ los paquetes de Windows, macOS y Linux
```

Go compila para macOS y Linux desde cualquier sistema (sin CGO). La versión de los paquetes viene de
`winres/winres.json` (y `web/version.js` tiene que ser la misma; la prueba lo comprueba). Solo el ejecutable de Windows: `go build -ldflags "-H windowsgui -s -w" -o AuroraRIG.exe .`

Para tocar solo la interfaz, sirve la carpeta `web/` y ábrela en Chrome o Edge:

```sh
python -m http.server 47822 --directory web
```

Al cambiar el ícono, vuelve a generar el `rsrc_windows_amd64.syso` con
[`go-winres`](https://github.com/tc-hib/go-winres): `go-winres make --arch amd64,386`.

```
aurora-rig/
├── main.go               # servidor local (todos los sistemas)
├── main_windows.go       # ventana WebView2 de Windows
├── main_unix.go          # macOS y Linux: ventana de app de Chrome/Edge/Brave
├── tools/empacotar.go    # paquetes de los tres sistemas en dist/
├── winres/               # íconos y versión (el .syso de Windows sale de aquí)
├── web/                  # la interfaz, integrada en el ejecutable
│   ├── index.html · app.css · app.js
│   ├── protocol.js       # SysEx, banco y versiones (Guitarra, Bajo, Acústica)
│   ├── midi.js           # conexión con el pedal y el simulador
│   ├── ir.js             # formato de los gabinetes y lectura de WAV
│   ├── cablib.js         # base de gabinetes (curvas y dibujos)
│   ├── presets.js        # tonos listos, guías de tono y clásicos
│   ├── tuner.js          # afinador
│   ├── metronome.js      # metrónomo (+ metro-timer.js, el reloj en un worker)
│   ├── recorder.js       # grabadora de tomas A/B y WAV
│   ├── pad.js            # pad de ambiente sintetizado
│   ├── share.js          # código de tono para compartir
│   ├── footctl.js        # pedalera MIDI de pie (Escenario)
│   └── version.js        # versión de la app
├── tests/                # pruebas en Node, sin dependencias
└── docs/img/             # imágenes de este README
```

**Idiomas.** La app está escrita en portugués; `web/i18n.js` cambia en pantalla cada texto por la traducción de `web/i18n/en.js`, `es.js` y `it.js`. Después de cambiar textos, ejecuta `node tools/i18n-extrair.mjs`, traduce los nuevos en `tools/i18n/trad-*.json` y ejecuta `node tools/i18n-juntar.mjs` (`npm test` avisa si falta alguno).

## Aviso

Proyecto independiente, sin relación con M-VAVE ni con CUVAVE. **CUBE Baby**, **M-VAVE** y **CUVAVE** son marcas de
sus dueños. Los pedales de la pestaña Clásicos tienen nombre y visual propios; el pedal famoso aparece solo como referencia de sonido
("estilo …"). Grabar en la memoria del pedal es bajo tu responsabilidad: haz el respaldo antes.

## Licencia

[MIT](LICENSE): puedes usar, copiar, modificar y distribuir, incluso en proyectos comerciales, manteniendo el aviso de
copyright.
