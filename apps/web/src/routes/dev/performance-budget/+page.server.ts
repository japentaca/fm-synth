import type { PerformanceBaseline } from '../../../../../../packages/fm-engine/perf/baseline-schema';
import performanceBaseline from '../../../../../../packages/fm-engine/perf/baseline.json';
import type { PageServerLoad } from './$types';

/**
 * RNF-5 pide que el sistema exponga la medición del presupuesto de rendimiento; esta ruta de
 * `/dev` es esa exposición, separada de `/` desde que `/` pasó a ser la portada de la biblioteca
 * (RF-32, §4.3). El presupuesto se importa como JSON estático: Vite lo incorpora al bundle del
 * servidor en build, así que no depende de leer el sistema de archivos del despliegue en tiempo
 * de ejecución.
 */
export const load: PageServerLoad = () => {
  const baseline = performanceBaseline as PerformanceBaseline;

  return {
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
