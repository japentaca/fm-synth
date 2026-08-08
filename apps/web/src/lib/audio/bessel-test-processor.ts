/// <reference path="./audio-worklet-global.d.ts" />

import { createBesselScenario, type BesselScenario } from './bessel-scenario';
import { FM_BESSEL_TEST_PROCESSOR_NAME } from './processor-name';

interface BesselProcessorOptions {
  carrierHz: number;
  modulatorHz: number;
  modulationIndex: number;
}

/**
 * `processorOptions` cruza el mismo tipo de límite que un mensaje de
 * `postMessage` (estructurado-clonado desde el hilo principal): un valor
 * faltante o no numérico no puede colarse como `undefined`/`NaN` hasta la
 * aritmética de fase, porque ahí no truena — `NaN | 0` en `advanceOperator`
 * cae en `0`, y el escenario renderizaría en silencio una portadora sin
 * modular en vez de fallar. Fallar acá, alto y claro, es mejor que un buffer
 * plausible pero mudo que sólo se nota comparando espectros.
 */
function requireFiniteNumber(value: number, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} debe ser un número finito; se recibió ${String(value)}`);
  }
  return value;
}

/**
 * Worklet de sólo prueba (historia de equivalencia del motor dentro y fuera
 * del navegador, §7.1, AD-28): ejecuta el mismo `createBesselScenario` que la
 * referencia de Node (`bessel-scenario.ts`), pero dentro de un
 * `AudioWorkletProcessor` real, para comprobar que el motor produce
 * resultados idénticos a ambos lados (RNF-6). No es producto — nunca se
 * registra desde `fm-node.ts` ni se sirve fuera del banco de Playwright.
 */
class FmBesselTestProcessor extends AudioWorkletProcessor {
  private readonly scenario: BesselScenario;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const processorOptions = (options?.processorOptions ?? {}) as Partial<BesselProcessorOptions>;
    this.scenario = createBesselScenario({
      carrierHz: requireFiniteNumber(processorOptions.carrierHz as number, 'carrierHz'),
      modulatorHz: requireFiniteNumber(processorOptions.modulatorHz as number, 'modulatorHz'),
      modulationIndex: requireFiniteNumber(processorOptions.modulationIndex as number, 'modulationIndex'),
      sampleRate
    });
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const primary = outputs[0]?.[0];
    if (primary === undefined) return true;

    this.scenario.renderBlock(primary);
    return true;
  }
}

registerProcessor(FM_BESSEL_TEST_PROCESSOR_NAME, FmBesselTestProcessor);
