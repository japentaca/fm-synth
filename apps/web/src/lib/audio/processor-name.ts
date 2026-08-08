/**
 * Nombre registrado del processor. Vive en su propio módulo, sin efectos
 * colaterales: tanto `fm-processor.ts` (que corre en el ámbito del worklet)
 * como `fm-node.ts` (hilo principal) lo importan, y ninguno de los dos puede
 * arrastrar al otro con sólo leer esta constante.
 */
export const FM_SYNTH_PROCESSOR_NAME = 'fm-synth-processor';
