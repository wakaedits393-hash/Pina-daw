# 🍍PIÑA DAW — Alpha 0.0.3

Estudio multipista web y móvil pensado para grabar, mezclar, aplicar efectos y exportar audio directamente desde el navegador (incluyendo flujos táctiles en teléfono).

## Funciones principales

* **Grabación y monitoreo de audio:** captura de audio por micrófono con monitoreo en vivo (`Mon: OFF / ON`), cuenta previa y metrónomo (`Metro: ON / OFF`) sincronizado con el BPM y compás, además de reproducción de las demás pistas mientras se graba.
* **Flujo de nuevo proyecto enfocado en micrófono:** al crear un proyecto nuevo se inicia una pista lista para grabar audio del micrófono; los instrumentos MIDI pueden añadirse después y editarse en el **Piano Roll**.
* **Reproducción de stems y transporte:** escucha individual por pista o conjunta de todas las pistas, control de volumen, mute, solo, **Beat Sequencer** y **Piano Roll**.
* **Cadena de efectos (FX) y amplificador simulado:** ecualizador de 3 bandas, distorsión, compresor, reverb y amplificador simulado con visualización de su imagen al abrir el panel.
* **Motor WASM + Web Audio:** integración de `window.createPinaDsp` (`pina_dsp.js` / `pina_dsp.wasm`) en `audio/engine.js` con gestión de memoria (`_malloc` / `_free`) y respaldo en Web Audio.
* **Exportación y masterización:** renderizado a WAV (16-bit o 24-bit, 44.1 kHz o 48 kHz) con ajuste de ganancia, normalización, corte de graves y limitador.

## Estructura del repositorio

* `.github/workflows/build-wasm.yaml`: compilación automática del módulo WebAssembly.
* `audio/`:
  * `effects.js`: cadena de efectos `EffectsChain` en Web Audio.
  * `engine.js`: motor `PinaAudioEngine`, canales, clips de audio, exportación WAV y puente con WASM.
  * `instruments.js`: librería de instrumentos y percusión.
  * `pina_dsp.js` y `pina_dsp.wasm`: módulo DSP compilado a WebAssembly.
  * `recorder.js`: grabación de audio por micrófono.
  * `waveform_webgl.js`: renderizado de forma de onda (`WaveformRenderer`).
* `cloud/cloud_storage.js`: almacenamiento local y sincronización de proyectos.
* `pina_dsp/`:
  * `Makefile`: configuración de compilación del módulo DSP.
  * `mezcla.cpp`: código fuente en C++ del DSP.
* `index.html`: interfaz principal del estudio, cajones (`Mixer`, `FX / Amp`, `Beat`, `Piano Roll`, `IA`) y modales.
* `manifest.json` y `sw.js`: configuración PWA y caché/Service Worker.
* `LICENSE` y `README.md`: licencia del proyecto y documentación.

## Uso y desarrollo

1. Sirve la carpeta del proyecto mediante un servidor HTTP local o publícalo en un hosting estático (como GitHub Pages o mediante tu flujo en `.github/workflows/build-wasm.yaml`) para que carguen correctamente los módulos y `pina_dsp.wasm`.
2. Abre la aplicación en tu navegador (escritorio o móvil) y crea o carga un proyecto para empezar a grabar, mezclar y exportar.
3. Si usas monitoreo de micrófono (`Mon: ON`), se recomienda usar auriculares para evitar retroalimentación con los altavoces.
