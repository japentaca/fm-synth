/**
 * Cronometra el motor desde afuera (RNF-5).
 *
 * El motor no puede cronometrarse a sí mismo: su `tsconfig.json` no declara
 * "lib" con DOM ni "types" con Node, así que una referencia a `performance` o
 * a `process.hrtime` ni siquiera compila dentro de `src` (RNF-6). Medir es
 * trabajo del anfitrión — acá, el arnés de Node; en el navegador, el mismo
 * rol lo cumple el worklet.
 */

import { createDefaultPatch, type Patch } from '@fm/core';
import { createEngine, DEFAULT_BLOCK_SIZE, DEFAULT_POLYPHONY } from '../../src/index';

export interface EngineCostSample {
  polyphony: number;
  blockSize: number;
  sampleRate: number;
  blocksMeasured: number;
  elapsedNs: number;
  nsPerBlock: number;
  nsPerVoicePerBlock: number;
}

export interface MeasureEngineCostOptions {
  polyphony?: number;
  blockSize?: number;
  sampleRate?: number;
  warmupBlocks?: number;
  measuredBlocks?: number;
}

/** Los 6 operadores habilitados a nivel máximo: el peor caso que acota RNF-5. */
function fullLoadPatch(): Patch {
  const patch = createDefaultPatch();
  for (const operator of patch.operators) {
    operator.enabled = true;
    operator.outputLevel = 99;
  }
  return patch;
}

/**
 * Mide el coste de `process()` con las `polyphony` voces sonando a máxima
 * carga. El calentamiento previo a cronometrar deja fuera el coste de la
 * primera compilación JIT, que no es representativo del régimen permanente
 * que describe RNF-5.
 */
export function measureEngineCost(options: MeasureEngineCostOptions = {}): EngineCostSample {
  const polyphony = options.polyphony ?? DEFAULT_POLYPHONY;
  const blockSize = options.blockSize ?? DEFAULT_BLOCK_SIZE;
  const sampleRate = options.sampleRate ?? 48_000;
  const warmupBlocks = options.warmupBlocks ?? 32;
  const measuredBlocks = options.measuredBlocks ?? 1_000;

  const engine = createEngine({ sampleRate, polyphony, blockSize });
  engine.setPatch(fullLoadPatch());

  for (let i = 0; i < polyphony; i += 1) {
    engine.noteOn(40 + i, 100);
  }

  const block = new Float32Array(blockSize);

  for (let i = 0; i < warmupBlocks; i += 1) engine.process(block);

  if (engine.metrics().activeVoices !== polyphony) {
    throw new Error(
      `la medición requiere las ${polyphony} voces sonando; hay ${engine.metrics().activeVoices} activas`
    );
  }

  const start = process.hrtime.bigint();
  for (let i = 0; i < measuredBlocks; i += 1) engine.process(block);
  const elapsedNs = Number(process.hrtime.bigint() - start);

  return {
    polyphony,
    blockSize,
    sampleRate,
    blocksMeasured: measuredBlocks,
    elapsedNs,
    nsPerBlock: elapsedNs / measuredBlocks,
    nsPerVoicePerBlock: elapsedNs / (measuredBlocks * polyphony)
  };
}
