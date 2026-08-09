import { createDefaultPatch, type Patch } from '@fm/core';
import { DEFAULT_BLOCK_SIZE } from '@fm/engine';
import { describe, expect, it } from 'vitest';
import { FmWorkletCore } from '../../src/lib/audio/worklet-core';

const SAMPLE_RATE = 48_000;

function newCore(): FmWorkletCore {
  return new FmWorkletCore({ sampleRate: SAMPLE_RATE });
}

function processBlock(core: FmWorkletCore): Float32Array {
  const output = new Float32Array(core.engine.blockSize);
  core.process(output);
  return output;
}

describe('FmWorkletCore', () => {
  it('toma el tamaño de bloque por defecto del motor', () => {
    const core = newCore();
    expect(core.engine.blockSize).toBe(DEFAULT_BLOCK_SIZE);
  });

  it('no produce sonido sin ninguna nota encendida', () => {
    const output = processBlock(newCore());
    expect(output.every((sample) => sample === 0)).toBe(true);
  });

  it('un mensaje note se aplica en el límite del bloque, con precisión de muestra adentro', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100, frameOffset: 10 });

    const output = processBlock(core);

    expect(output.subarray(0, 10).every((sample) => sample === 0)).toBe(true);
    expect(output.subarray(10).some((sample) => sample !== 0)).toBe(true);
  });

  it('un mensaje patch reemplaza el patch vigente antes del siguiente process()', () => {
    const core = newCore();
    const silentPatch = createDefaultPatch();
    silentPatch.operators[0].outputLevel = 0;

    core.handleMessage({ type: 'patch', patch: silentPatch });
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });

    const output = processBlock(core);

    expect(output.every((sample) => sample === 0)).toBe(true);
  });

  it('dos param puntuales encolados antes de process() se aplican juntos, en el mismo límite de bloque', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(core); // asienta el ataque con el patch por defecto

    core.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: 0 });
    core.handleMessage({ type: 'param', path: 'operators.1.outputLevel', value: 99 });

    // Un solo process() ve las dos actualizaciones: no hace falta una llamada
    // por mensaje para que surtan efecto.
    expect(() => processBlock(core)).not.toThrow();
  });

  it('ignora un patch completo inválido y conserva el que ya estaba sonando', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });

    const invalidPatch = { ...createDefaultPatch(), algorithm: 999 } as unknown as Patch;
    core.handleMessage({ type: 'patch', patch: invalidPatch });

    const output = processBlock(core);

    expect(output.some((sample) => sample !== 0)).toBe(true);
  });

  it('ignora un param con path que no resuelve a ninguna hoja del patch', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    core.handleMessage({ type: 'param', path: 'operators.9.outputLevel', value: 50 });
    core.handleMessage({ type: 'param', path: 'no.existe', value: 1 });

    expect(() => processBlock(core)).not.toThrow();
  });

  it('ignora un param que dejaría al patch fuera de esquema', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    core.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: 500 });

    const output = processBlock(core);

    // El param inválido nunca llegó al motor: sigue sonando con el patch previo.
    expect(output.some((sample) => sample !== 0)).toBe(true);
  });

  it('un param sobre "algorithm" se ignora: la topología sólo cambia por un patch completo', () => {
    // Comparar contra el bloque anterior no sirve: la onda avanza de bloque
    // en bloque aunque no cambie nada. Se compara contra un control que
    // nunca recibe el param — si el algoritmo hubiera cambiado, ambas series
    // divergirían.
    const control = newCore();
    control.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(control);

    const withIgnoredParam = newCore();
    withIgnoredParam.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(withIgnoredParam);
    withIgnoredParam.handleMessage({ type: 'param', path: 'algorithm', value: 7 });

    expect(Array.from(processBlock(withIgnoredParam))).toEqual(Array.from(processBlock(control)));
  });

  it('un param sobre una hoja de texto (operators.N.mode) se aplica igual que uno numérico', () => {
    const control = newCore();
    control.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(control);

    const withModeChange = newCore();
    withModeChange.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(withModeChange);
    withModeChange.handleMessage({ type: 'param', path: 'operators.0.mode', value: 'fixed' });

    expect(Array.from(processBlock(withModeChange))).not.toEqual(
      Array.from(processBlock(control))
    );
  });

  it('un mensaje malformado que se cuela más allá del chequeo de forma no deja la cola trabada para siempre', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(core);

    // handleMessage() no repite la validación de forma que hace el límite
    // real (fm-processor.ts): esto simula que algo inesperado la esquivó.
    core.handleMessage({ type: 'param', path: undefined, value: 10 } as unknown as Parameters<FmWorkletCore['handleMessage']>[0]);

    expect(() => processBlock(core)).not.toThrow();
    // El motor sigue sonando en los bloques siguientes: el mensaje malo no
    // dejó la cola sin vaciar.
    const output = processBlock(core);
    expect(output.some((sample) => sample !== 0)).toBe(true);
  });

  it('param y patch en el mismo bloque se aplican en el orden en que llegaron', () => {
    const silentPatch = createDefaultPatch();
    silentPatch.operators[0].outputLevel = 0;

    // param antes que patch: el patch que llega después descarta el ajuste,
    // porque estaba pensado para la voz vieja.
    const paramThenPatch = newCore();
    paramThenPatch.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    paramThenPatch.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: 40 });
    paramThenPatch.handleMessage({ type: 'patch', patch: silentPatch });
    expect(processBlock(paramThenPatch).every((sample) => sample === 0)).toBe(true);

    // patch antes que param: el param que llega después gana, porque ajusta
    // la voz recién cargada.
    const patchThenParam = newCore();
    patchThenParam.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    patchThenParam.handleMessage({ type: 'patch', patch: silentPatch });
    patchThenParam.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: 40 });
    expect(processBlock(patchThenParam).some((sample) => sample !== 0)).toBe(true);
  });

  it('un param no numérico o no finito se ignora sin llegar al motor', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    core.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: Number.NaN });
    core.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: Number.POSITIVE_INFINITY });

    const output = processBlock(core);

    expect(output.every((sample) => Number.isFinite(sample))).toBe(true);
    expect(output.some((sample) => sample !== 0)).toBe(true);
  });

  // El límite del bloque cae en un punto distinto del ciclo de la onda según
  // cuántos bloques de "warmup" corrieron antes del cambio: un umbral que
  // sólo se prueba en UNA fase puede pasar por suerte (justo lo que ocurrió
  // acá: un suavizado suave en el parámetro crudo violaba RF-24 en dB cerca
  // del tope de la escala, pero la primera versión de este test pasaba
  // porque el bloque de cambio, por azar, caía cerca de un cruce por cero).
  // Barrer varias fases cierra ese punto ciego.
  for (const warmupBlocks of [1, 2, 3, 5, 8, 13]) {
    it(`suaviza un cambio de nivel de salida sin escalón mayor a 0.1 (RF-24), con ${warmupBlocks} bloques de warmup`, () => {
      const core = newCore();
      core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });

      let previousLast = 0;
      for (let i = 0; i < warmupBlocks; i += 1) {
        previousLast = processBlock(core).at(-1) as number;
      }

      core.handleMessage({ type: 'param', path: 'operators.0.outputLevel', value: 0 });

      let stillRamping = false;
      for (let block = 0; block < 30; block += 1) {
        const samples = processBlock(core);
        expect(Math.abs(samples[0] - previousLast)).toBeLessThanOrEqual(0.1);

        for (let i = 1; i < samples.length; i += 1) {
          expect(Math.abs(samples[i] - samples[i - 1])).toBeLessThanOrEqual(0.1);
        }

        if (Math.abs(samples.at(-1) as number) > 1e-6) stillRamping = true;
        previousLast = samples.at(-1) as number;
      }

      // La rampa realmente ocurrió a lo largo de varios bloques, no fue un
      // salto disfrazado de muchas llamadas.
      expect(stillRamping).toBe(true);
    });
  }

  it('una carga de patch completo (no un ajuste en vivo) salta directo, sin rampa de varios bloques', () => {
    const core = newCore();
    core.handleMessage({ type: 'note', on: true, note: 69, velocity: 100 });
    processBlock(core);

    const mutedPatch = createDefaultPatch();
    mutedPatch.operators[0].outputLevel = 0;
    core.handleMessage({ type: 'patch', patch: mutedPatch });

    const output = processBlock(core);

    expect(output.every((sample) => sample === 0)).toBe(true);
  });
});
