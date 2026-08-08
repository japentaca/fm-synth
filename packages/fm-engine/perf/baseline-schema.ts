/**
 * Forma de la línea base de coste versionada en el repositorio (RNF-5).
 *
 * `nsPerVoicePerBlock` es la magnitud que CI compara contra la línea base: no
 * depende de cuántos bloques se midan, así que corridas de distinta duración
 * siguen siendo comparables entre sí. `allowedRegressionRatio` es el margen
 * acordado sobre esa cifra — absorbe el ruido de máquina a máquina sin dejar
 * de atrapar una regresión real.
 *
 * `reference` es la medición absoluta del escenario de 16 voces × 6
 * operadores, anotada junto a la máquina en que se tomó: una referencia
 * declarada (RNF-5), no una puerta de CI. La puerta de CI es la regresión
 * relativa de `nsPerVoicePerBlock`.
 */

export interface PerformanceBaselineMachine {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCount: number;
  nodeVersion: string;
}

export interface PerformanceBaselineReference {
  measuredAt: string;
  machine: PerformanceBaselineMachine;
  polyphony: number;
  operatorsPerVoice: number;
  /** Duración real de un bloque a la tasa de muestreo medida, en nanosegundos. */
  realTimeNsPerBlock: number;
  /** Tiempo de proceso medido por bloque con la carga completa, en nanosegundos. */
  measuredNsPerBlock: number;
  /** `measuredNsPerBlock / realTimeNsPerBlock`: fracción de un núcleo que consume RNF-5. */
  cpuFraction: number;
}

export interface PerformanceBaseline {
  description: string;
  blockSize: number;
  sampleRate: number;
  polyphony: number;
  nsPerVoicePerBlock: number;
  allowedRegressionRatio: number;
  reference: PerformanceBaselineReference;
}
