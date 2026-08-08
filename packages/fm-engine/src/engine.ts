import { createDefaultPatch, type Patch } from '@fm/core';
import {
  createVoice,
  releaseVoice,
  renderVoiceInto,
  startVoice,
  tuneVoice,
  type Voice
} from './voice';

/** Cuanto de render de Web Audio: el motor procesa en bloques de este tamaño. */
export const DEFAULT_BLOCK_SIZE = 128;

export const DEFAULT_POLYPHONY = 16;

export interface EngineOptions {
  sampleRate: number;
  /** Voces simultáneas. Configurable (RF-21). */
  polyphony?: number;
  blockSize?: number;
}

export interface EngineMetrics {
  activeVoices: number;
  blocksProcessed: number;
}

/**
 * Superficie del motor. Es todo lo que el anfitrión —el worklet en el navegador,
 * el arnés en Node— puede pedirle. No expone nada del entorno de ejecución: el
 * mismo módulo corre en los dos lados sin adaptadores (RNF-6).
 */
export interface Engine {
  readonly sampleRate: number;
  readonly blockSize: number;
  readonly polyphony: number;

  setPatch(patch: Patch): void;

  /**
   * `frameOffset` ubica el evento dentro del bloque que se está por procesar:
   * los disparos tienen precisión de muestra, no de bloque (RF-22).
   */
  noteOn(note: number, velocity: number, frameOffset?: number): void;
  noteOff(note: number, frameOffset?: number): void;

  /** Escribe exactamente `blockSize` muestras en `output`. */
  process(output: Float32Array): void;

  /**
   * Devuelve siempre la misma instancia, actualizada en el lugar: leer las
   * métricas no reserva memoria (RNF-4).
   */
  metrics(): EngineMetrics;
}

function requirePositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} debe ser un entero positivo; se recibió ${value}`);
  }
  return value;
}

/**
 * Construye el motor. Todo lo que el camino de audio toca se reserva acá: una
 * vez construido, `process` no asigna memoria ni depende del recolector de
 * basura (RNF-4).
 */
export function createEngine(options: EngineOptions): Engine {
  const { sampleRate } = options;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate debe ser un número positivo; se recibió ${sampleRate}`);
  }

  const blockSize = requirePositiveInteger(options.blockSize ?? DEFAULT_BLOCK_SIZE, 'blockSize');
  const polyphony = requirePositiveInteger(options.polyphony ?? DEFAULT_POLYPHONY, 'polyphony');

  const metrics: EngineMetrics = { activeVoices: 0, blocksProcessed: 0 };

  // Todas las voces existen desde la construcción; note-on sólo las enciende.
  const voices: Voice[] = [];
  for (let i = 0; i < polyphony; i += 1) {
    voices.push(createVoice());
  }

  let patch: Patch = createDefaultPatch();
  let noteCounter = 0;

  return {
    sampleRate,
    blockSize,
    polyphony,

    setPatch(next: Patch): void {
      patch = next;

      // Un cambio de patch reafina lo que ya está sonando: la voz no conserva
      // una copia del patch con la que pueda divergir (RF-30).
      for (const voice of voices) {
        if (voice.active) {
          tuneVoice(voice, patch, sampleRate);
        }
      }
    },

    noteOn(note: number, _velocity: number, _frameOffset = 0): void {
      // La velocidad entra con la sensibilidad a la pulsación (RF-16), y el
      // offset de muestra con la cola de eventos (RF-22): sus historias.
      for (const voice of voices) {
        if (voice.active) continue;

        noteCounter += 1;
        startVoice(voice, patch, note, sampleRate, noteCounter);
        return;
      }

      // Sin voces libres no suena. El robo de la voz más antigua (RF-21) llega
      // con la polifonía.
    },

    noteOff(note: number, _frameOffset = 0): void {
      // Soltar la nota no apaga la voz: la deja liberándose. Sigue contando
      // como activa hasta que su envolvente termina (RF-7, RF-9).
      for (const voice of voices) {
        if (voice.active && voice.note === note) {
          releaseVoice(voice, patch, sampleRate);
        }
      }
    },

    process(output: Float32Array): void {
      if (output.length !== blockSize) {
        throw new RangeError(
          `el bloque de salida debe tener ${blockSize} muestras; se recibieron ${output.length}`
        );
      }

      output.fill(0);

      let active = 0;
      for (const voice of voices) {
        if (!voice.active) continue;

        renderVoiceInto(voice, patch, sampleRate, output);

        // Se cuenta después de renderizar: una voz que agotó su liberación en
        // este bloque ya no está activa al terminarlo.
        if (voice.active) active += 1;
      }

      metrics.activeVoices = active;
      metrics.blocksProcessed += 1;
    },

    metrics(): EngineMetrics {
      return metrics;
    }
  };
}
