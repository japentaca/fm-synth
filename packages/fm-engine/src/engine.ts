import { createDefaultPatch, type Patch } from '@fm/core';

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
 *
 * Por ahora la superficie está completa y el DSP vacío —`process` entrega
 * silencio—; las historias siguientes lo llenan operador por operador.
 */
export function createEngine(options: EngineOptions): Engine {
  const { sampleRate } = options;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate debe ser un número positivo; se recibió ${sampleRate}`);
  }

  const blockSize = requirePositiveInteger(options.blockSize ?? DEFAULT_BLOCK_SIZE, 'blockSize');
  const polyphony = requirePositiveInteger(options.polyphony ?? DEFAULT_POLYPHONY, 'polyphony');

  const metrics: EngineMetrics = { activeVoices: 0, blocksProcessed: 0 };

  let patch: Patch = createDefaultPatch();

  return {
    sampleRate,
    blockSize,
    polyphony,

    setPatch(next: Patch): void {
      patch = next;
    },

    noteOn(_note: number, _velocity: number, _frameOffset = 0): void {
      // Historia 11: cola de eventos preasignada y asignación de voces.
    },

    noteOff(_note: number, _frameOffset = 0): void {
      // Historia 11.
    },

    process(output: Float32Array): void {
      if (output.length !== blockSize) {
        throw new RangeError(
          `el bloque de salida debe tener ${blockSize} muestras; se recibieron ${output.length}`
        );
      }

      // El motor entrega silencio hasta que exista el operador. Escribe el
      // bloque entero igual: el anfitrión nunca recibe un buffer sin tocar.
      output.fill(0);

      metrics.activeVoices = 0;
      metrics.blocksProcessed += 1;

      void patch;
    },

    metrics(): EngineMetrics {
      return metrics;
    }
  };
}
