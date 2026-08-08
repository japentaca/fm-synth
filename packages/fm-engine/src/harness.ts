import type { Engine } from './engine';

/**
 * Renderiza `frames` muestras bloque a bloque y las acumula en un solo buffer.
 *
 * Es la base de toda verificación offline: la comprobación espectral de Bessel,
 * la estabilidad numérica de las 32 topologías y la continuidad de la envolvente
 * se miden sobre lo que devuelve esta función. Corre en Node sobre el mismo
 * motor que el worklet ejecuta en el navegador, sin sustitutos de API (RNF-6).
 *
 * Si `frames` no es múltiplo de `blockSize`, el último bloque se procesa entero
 * y se copia sólo lo pedido: el motor avanza en bloques completos, como en el
 * anfitrión real.
 */
export function renderBlocks(engine: Engine, frames: number): Float32Array {
  if (!Number.isInteger(frames) || frames < 0) {
    throw new RangeError(`frames debe ser un entero no negativo; se recibió ${frames}`);
  }

  const output = new Float32Array(frames);
  const block = new Float32Array(engine.blockSize);

  for (let written = 0; written < frames; written += engine.blockSize) {
    engine.process(block);

    const remaining = frames - written;
    output.set(remaining < block.length ? block.subarray(0, remaining) : block, written);
  }

  return output;
}
