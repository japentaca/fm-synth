import {
  advanceOperator,
  createOperatorState,
  DEFAULT_BLOCK_SIZE,
  Q32_PER_RADIAN,
  renderBlocks,
  setOperatorFrequency,
  type Engine,
  type EngineMetrics
} from '@fm/engine';

/**
 * Escenario de dos operadores (portador + modulador) para la verificación de
 * Bessel de RNF-1 (§7.1, criterio de aceptación 1). Vive acá, no en
 * `packages/fm-engine`, porque el enrutamiento portador/modulador entre
 * operadores distintos todavía no existe en el patch (RF-11 pendiente): hoy
 * sólo es alcanzable con las primitivas de operador sueltas, las mismas que
 * ya verifica `packages/fm-engine/test/spectrum.test.ts` fuera del
 * navegador.
 *
 * Este módulo es el único lugar donde vive esa construcción, para que el
 * worklet de prueba (`bessel-test-processor.ts`) y la referencia de Node del
 * banco de Playwright corran exactamente el mismo código — no una
 * reimplementación paralela que pudiera divergir en silencio de lo que RNF-6
 * exige que sea "el mismo módulo".
 */
export interface BesselScenarioOptions {
  readonly carrierHz: number;
  readonly modulatorHz: number;
  readonly modulationIndex: number;
  readonly sampleRate: number;
}

export interface BesselScenario {
  renderBlock(output: Float32Array): void;
}

export function createBesselScenario(options: BesselScenarioOptions): BesselScenario {
  const modulator = createOperatorState();
  const carrier = createOperatorState();
  setOperatorFrequency(modulator, options.modulatorHz, options.sampleRate);
  setOperatorFrequency(carrier, options.carrierHz, options.sampleRate);

  return {
    renderBlock(output: Float32Array): void {
      for (let i = 0; i < output.length; i += 1) {
        const modulatorSample = advanceOperator(modulator);
        const phaseOffset = modulatorSample * options.modulationIndex * Q32_PER_RADIAN;
        output[i] = advanceOperator(carrier, phaseOffset);
      }
    }
  };
}

/**
 * Renderiza el escenario con `renderBlocks`, el arnés offline de Node (§7.1):
 * la mitad "fuera del navegador" de la verificación de paridad corre sobre el
 * mismo camino que el resto de las comprobaciones offline del motor (la
 * estabilidad numérica de las 32 topologías, la continuidad de la
 * envolvente), no sobre un bucle aparte.
 */
export function renderBesselScenarioOffline(options: BesselScenarioOptions, frames: number): Float32Array {
  const scenario = createBesselScenario(options);
  const metrics: EngineMetrics = { activeVoices: 0, blocksProcessed: 0 };

  const engine: Engine = {
    sampleRate: options.sampleRate,
    blockSize: DEFAULT_BLOCK_SIZE,
    polyphony: 1,
    setPatch: () => {},
    noteOn: () => {},
    noteOff: () => {},
    process: (output: Float32Array) => scenario.renderBlock(output),
    metrics: () => metrics
  };

  return renderBlocks(engine, frames);
}
