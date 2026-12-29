# 🍍 Piña DAW

Open source DAW para Android y Web, inspirado en la facilidad de BandLab y la interfaz de FL Studio.

## Estado

- [x] Repositorio creado
- [x] Prototipo de secuenciador (Web Audio API)
- [ ] Piano roll
- [x] Grabación de micrófono
- [x] Mezclador
- [ ] Exportación a WAV
- [ ] Empaquetado APK (Capacitor/PWA)

## Estructura del proyecto

- `index.html`: interfaz principal del estudio, línea de tiempo, secuenciador y panel de efectos.
- `sw.js`: Service Worker para caché offline de la aplicación y los módulos de audio.
- `manifest.json`: configuración de Progressive Web App (PWA).
- `audio/engine.js`: motor central de pistas, mezcla, volumen, mute/solo y bus master.
- `audio/instruments.js`: reproducción de instrumentos/samples y percusión con respaldo sintético.
- `audio/effects.js`: cadena de efectos Web Audio (filtro paso-alto/ruido, distorsión, compresor y reverb).

## Tecnología

- HTML/CSS/JavaScript (ES Modules)
- Web Audio API
- PWA (Progressive Web App)
- Capacitor (para Android)

## Licencia

MIT
