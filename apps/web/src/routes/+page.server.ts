import { createDefaultPatch } from '@fm/core';
import type { PerformanceBaseline } from '../../../../packages/fm-engine/perf/baseline-schema';
import performanceBaseline from '../../../../packages/fm-engine/perf/baseline.json';
import type { PageServerLoad } from './$types';

/**
 * Carga en el servidor: la portada de la biblioteca se renderiza sin
 * JavaScript en el cliente (RF-34). Por ahora sólo demuestra que la app
 * consume el patch de fm-core, la única definición que existe.
 *
 * El presupuesto de rendimiento (RNF-5) se importa como JSON estático: Vite
 * lo incorpora al bundle del servidor en build, así que no depende de leer
 * el sistema de archivos del despliegue en tiempo de ejecución.
 */
export const load: PageServerLoad = () => {
  const patch = createDefaultPatch();
  const baseline = performanceBaseline as PerformanceBaseline;

  return {
    patchName: patch.name,
    algorithm: patch.algorithm,
    operatorCount: patch.operators.length,
    performance: {
      nsPerVoicePerBlock: baseline.nsPerVoicePerBlock,
      allowedRegressionRatio: baseline.allowedRegressionRatio,
      referencePolyphony: baseline.reference.polyphony,
      referenceOperatorsPerVoice: baseline.reference.operatorsPerVoice,
      referenceCpuFractionPercent: baseline.reference.cpuFraction * 100,
      referenceMachine: `${baseline.reference.machine.cpuModel} (${baseline.reference.machine.platform}/${baseline.reference.machine.arch})`,
      referenceMeasuredAt: baseline.reference.measuredAt
    }
  };
};
