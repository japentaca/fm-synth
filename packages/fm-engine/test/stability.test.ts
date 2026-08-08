import { ALGORITHMS, createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, renderBlocks } from '../src/index';
import { MAX_VOICE_EXCURSION } from '../src/voice';

/**
 * Estabilidad numérica del camino de audio (RNF-2, RNF-3, criterios §7.2).
 *
 * `§7.2` pide un barrido de las 32 topologías con los 6 operadores al máximo:
 * distinto de la salida solista de `feedback.test.ts` (RF-13, que aísla el
 * operador con realimentación para verificar el promediado), acá los seis
 * suman a la vez, que es el caso que de verdad puede acumular excursión.
 */

const SAMPLE_RATE = 48_000;
const NOTE = 69; // A4

/** Los 6 operadores habilitados a nivel y realimentación máximos: el peor caso de RNF-2. */
function fullLoadPatch(algorithmNumber: number): Patch {
  const patch = createDefaultPatch();
  patch.algorithm = algorithmNumber;
  patch.feedback = 7;
  for (const operator of patch.operators) {
    operator.enabled = true;
    operator.outputLevel = 99;
  }
  return patch;
}

function findInstability(buffer: Float32Array): number {
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i];
    if (!Number.isFinite(sample) || Math.abs(sample) > MAX_VOICE_EXCURSION) return i;
  }
  return -1;
}

describe('las 32 topologías con los 6 operadores y la realimentación al máximo no exceden ±4.0 (RNF-2, §7.2)', () => {
  it.each(ALGORITHMS.map((_, index) => index + 1))('algoritmo %i: un segundo sostenido no produce NaN/Inf ni excursión superior a ±4.0', (algorithmNumber) => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(fullLoadPatch(algorithmNumber));
    engine.noteOn(NOTE, 127);

    const output = renderBlocks(engine, SAMPLE_RATE);
    const at = findInstability(output);

    expect(at, `inestabilidad en la muestra ${at}: ${at >= 0 ? output[at] : ''}`).toBe(-1);
  });
});

describe('la acumulación de fase no se degrada en notas sostenidas de duración arbitraria (RNF-3)', () => {
  it(
    'la frecuencia medida al inicio y muy avanzada la nota es la misma, sin deriva',
    () => {
      const patch = createDefaultPatch();
      const engine = createEngine({ sampleRate: SAMPLE_RATE });
      engine.setPatch(patch);
      engine.noteOn(NOTE, 100);

      // Deja pasar varios minutos de audio antes de medir: si la fase se
      // degradara por acumulación de error de punto flotante, se notaría
      // acá, no en los primeros milisegundos. El acumulador es un entero
      // Q32 que da la vuelta por desbordamiento (RF-1, RNF-3): la aritmética
      // es exactamente modular, sin redondeo que se acumule, así que el
      // fenómeno que este test descarta no depende del tiempo transcurrido
      // más allá de ejercitar bastantes vueltas del acumulador.
      const longRunSamples = SAMPLE_RATE * 60 * 5;
      let rendered = 0;
      const block = new Float32Array(engine.blockSize);
      while (rendered < longRunSamples) {
        engine.process(block);
        rendered += block.length;
      }

      const measured = renderBlocks(engine, SAMPLE_RATE);
      for (const sample of measured) {
        expect(Number.isFinite(sample)).toBe(true);
      }

      let crossings = 0;
      for (let i = 1; i < measured.length; i += 1) {
        if (measured[i - 1] <= 0 && measured[i] > 0) crossings += 1;
      }
      // A4 = 440 Hz: ~440 cruces ascendentes por segundo. Una tolerancia de
      // un puñado de ciclos exige que el incremento de fase siga siendo el
      // mismo tras cinco minutos de acumulación, no sólo al principio de la
      // nota.
      expect(crossings).toBeGreaterThanOrEqual(438);
      expect(crossings).toBeLessThanOrEqual(442);
    },
    60_000
  );
});
