#include <algorithm>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

struct PistaMono {
    std::vector<float> muestras;
    float ganancia = 1.0f;
    float pan = 0.0f; // -1.0f (izq), 0.0f (centro), 1.0f (der)
};

struct PistaEstereo {
    std::vector<float> izq;
    std::vector<float> der;
    float ganancia = 1.0f;
    float pan = 0.0f; // -1.0f (izq), 0.0f (centro), 1.0f (der)
};

float picoMaximo(const std::vector<float>& buffer) {
    float pico = 0.0f;
    for (float m : buffer) {
        pico = std::max(pico, std::fabs(m));
    }
    return pico;
}

void normalizar(std::vector<float>& buffer, float picoObjetivo = 0.95f) {
    float picoActual = picoMaximo(buffer);
    if (picoActual <= 1e-6f || buffer.empty()) return;
    float factor = picoObjetivo / picoActual;
    for (float& m : buffer) {
        m = std::max(-1.0f, std::min(1.0f, m * factor));
    }
}

std::vector<float> mezclarEstereo(const std::vector<PistaMono>& pistas) {
    size_t maxLen = 0;
    for (const auto& p : pistas) {
        if (p.muestras.size() > maxLen) maxLen = p.muestras.size();
    }

    std::vector<float> estereo(maxLen * 2, 0.0f);
    constexpr float PI = 3.14159265358979323846f;

    for (const auto& p : pistas) {
        float panClamped = std::max(-1.0f, std::min(1.0f, p.pan));
        float angulo = (panClamped + 1.0f) * 0.25f * PI;
        float ganL = p.ganancia * std::cos(angulo);
        float ganR = p.ganancia * std::sin(angulo);

        for (size_t i = 0; i < p.muestras.size(); ++i) {
            estereo[i * 2] += p.muestras[i] * ganL;
            estereo[i * 2 + 1] += p.muestras[i] * ganR;
        }
    }

    for (float& s : estereo) {
        s = std::max(-1.0f, std::min(1.0f, s));
    }
    return estereo;
}

// Mezcla pistas estereo conservando L y R de cada una
std::vector<float> mezclarPistasEstereo(const std::vector<PistaEstereo>& pistas) {
    size_t maxLen = 0;
    for (const auto& p : pistas) {
        size_t len = std::max(p.izq.size(), p.der.size());
        if (len > maxLen) maxLen = len;
    }

    std::vector<float> estereo(maxLen * 2, 0.0f);
    constexpr float PI = 3.14159265358979323846f;

    for (const auto& p : pistas) {
        float panClamped = std::max(-1.0f, std::min(1.0f, p.pan));
        float angulo = (panClamped + 1.0f) * 0.25f * PI;
        float ganL = p.ganancia * std::cos(angulo);
        float ganR = p.ganancia * std::sin(angulo);

        size_t len = std::max(p.izq.size(), p.der.size());
        for (size_t i = 0; i < len; ++i) {
            float l = (i < p.izq.size()) ? p.izq[i] : 0.0f;
            float r = (i < p.der.size()) ? p.der[i] : 0.0f;
            estereo[i * 2] += l * ganL;
            estereo[i * 2 + 1] += r * ganR;
        }
    }

    for (float& s : estereo) {
        s = std::max(-1.0f, std::min(1.0f, s));
    }
    return estereo;
}

uint16_t leerLe16(const char* p) {
    return static_cast<uint16_t>(static_cast<uint8_t>(p[0])) |
           (static_cast<uint16_t>(static_cast<uint8_t>(p[1])) << 8);
}

uint32_t leerLe32(const char* p) {
    return static_cast<uint32_t>(static_cast<uint8_t>(p[0])) |
           (static_cast<uint32_t>(static_cast<uint8_t>(p[1])) << 8) |
           (static_cast<uint32_t>(static_cast<uint8_t>(p[2])) << 16) |
           (static_cast<uint32_t>(static_cast<uint8_t>(p[3])) << 24);
}

bool cargarWavEstereo16(const std::string& ruta, PistaEstereo& salida, uint32_t& sampleRateOut) {
    std::ifstream in(ruta, std::ios::binary);
    if (!in) return false;

    char riffHeader[12];
    if (!in.read(riffHeader, 12)) return false;
    if (std::string(riffHeader, 4) != "RIFF" || std::string(riffHeader + 8, 4) != "WAVE") {
        return false;
    }

    bool fmtOk = false;
    uint16_t canales = 0;
    uint16_t bitsPorMuestra = 0;
    sampleRateOut = 0;

    while (in) {
        char chunkHdr[8];
        if (!in.read(chunkHdr, 8)) break;

        std::string chunkId(chunkHdr, 4);
        uint32_t chunkSize = leerLe32(chunkHdr + 4);

        if (chunkId == "fmt ") {
            if (chunkSize < 16) return false;
            std::vector<char> fmtData(chunkSize);
            if (!in.read(fmtData.data(), static_cast<std::streamsize>(chunkSize))) return false;

            uint16_t audioFormat = leerLe16(fmtData.data());
            canales = leerLe16(fmtData.data() + 2);
            sampleRateOut = leerLe32(fmtData.data() + 4);
            bitsPorMuestra = leerLe16(fmtData.data() + 14);

            if (audioFormat != 1 || bitsPorMuestra != 16 || (canales != 1 && canales != 2)) {
                return false;
            }
            fmtOk = true;
        } else if (chunkId == "data") {
            if (!fmtOk) return false;

            size_t totalBytes = chunkSize;
            size_t bytesPorFrame = static_cast<size_t>(canales) * 2;
            if (bytesPorFrame == 0) return false;

            size_t numFrames = totalBytes / bytesPorFrame;
            std::vector<char> rawData(numFrames * bytesPorFrame);
            if (!in.read(rawData.data(), static_cast<std::streamsize>(rawData.size()))) return false;

            salida.izq.assign(numFrames, 0.0f);
            salida.der.assign(numFrames, 0.0f);

            for (size_t f = 0; f < numFrames; ++f) {
                size_t idx = f * bytesPorFrame;
                int16_t sL = static_cast<int16_t>(leerLe16(rawData.data() + idx));
                float fL = static_cast<float>(sL) / 32768.0f;

                if (canales == 1) {
                    salida.izq[f] = fL;
                    salida.der[f] = fL;
                } else {
                    int16_t sR = static_cast<int16_t>(leerLe16(rawData.data() + idx + 2));
                    float fR = static_cast<float>(sR) / 32768.0f;
                    salida.izq[f] = fL;
                    salida.der[f] = fR;
                }
            }

            if (chunkSize % 2 == 1) {
                in.seekg(1, std::ios::cur);
            }
            return true;
        } else {
            std::streamoff skip = static_cast<std::streamoff>(chunkSize);
            if (chunkSize % 2 == 1) skip += 1;
            in.seekg(skip, std::ios::cur);
        }
    }

    return false;
}

void escribirLe16(std::ofstream& out, uint16_t val) {
    char b[2];
    b[0] = static_cast<char>(val & 0xFF);
    b[1] = static_cast<char>((val >> 8) & 0xFF);
    out.write(b, 2);
}

void escribirLe32(std::ofstream& out, uint32_t val) {
    char b[4];
    b[0] = static_cast<char>(val & 0xFF);
    b[1] = static_cast<char>((val >> 8) & 0xFF);
    b[2] = static_cast<char>((val >> 16) & 0xFF);
    b[3] = static_cast<char>((val >> 24) & 0xFF);
    out.write(b, 4);
}

bool guardarWavEstereo16(const std::string& ruta, const std::vector<float>& estereo, uint32_t sampleRate = 44100) {
    std::ofstream out(ruta, std::ios::binary);
    if (!out) return false;

    const uint16_t canales = 2;
    const uint16_t bitsPorMuestra = 16;
    const uint16_t blockAlign = canales * (bitsPorMuestra / 8);
    const uint32_t byteRate = sampleRate * blockAlign;
    const uint32_t dataSize = static_cast<uint32_t>(estereo.size() * sizeof(int16_t));
    const uint32_t chunkSize = 36 + dataSize;

    out.write("RIFF", 4);
    escribirLe32(out, chunkSize);
    out.write("WAVE", 4);

    out.write("fmt ", 4);
    escribirLe32(out, 16);
    escribirLe16(out, 1);
    escribirLe16(out, canales);
    escribirLe32(out, sampleRate);
    escribirLe32(out, byteRate);
    escribirLe16(out, blockAlign);
    escribirLe16(out, bitsPorMuestra);

    out.write("data", 4);
    escribirLe32(out, dataSize);

    for (float s : estereo) {
        float clamped = std::max(-1.0f, std::min(1.0f, s));
        int16_t pcm = static_cast<int16_t>(clamped >= 0.0f ? clamped * 32767.0f : clamped * 32768.0f);
        escribirLe16(out, static_cast<uint16_t>(pcm));
    }

    return out.good();
}

int main() {
    PistaEstereo pistaCargada;
    uint32_t sr = 44100;

    if (!cargarWavEstereo16("salida.wav", pistaCargada, sr)) {
        std::cerr << "No se pudo leer salida.wav (verifica que sea WAV PCM de 16 bits).\n";
        return 1;
    }

    pistaCargada.ganancia = 0.9f;
    pistaCargada.pan = 0.0f;

    auto mezcla = mezclarPistasEstereo({pistaCargada});
    normalizar(mezcla, 0.95f);

    if (!guardarWavEstereo16("procesado.wav", mezcla, sr)) {
        std::cerr << "Error al guardar procesado.wav\n";
        return 1;
    }

    std::cout << "Sample rate leido: " << sr << " Hz\n";
    std::cout << "Frames L: " << pistaCargada.izq.size() << " | Frames R: " << pistaCargada.der.size() << "\n";
    std::cout << "Pico normalizado: " << picoMaximo(mezcla) << "\n";
    std::cout << "Exportado: procesado.wav\n";
    return 0;
}
