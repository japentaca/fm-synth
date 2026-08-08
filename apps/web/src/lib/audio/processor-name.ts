/**
 * Nombre registrado del processor. Vive en su propio módulo, sin efectos
 * colaterales: tanto `fm-processor.ts` (que corre en el ámbito del worklet)
 * como `fm-node.ts` (hilo principal) lo importan, y ninguno de los dos puede
 * arrastrar al otro con sólo leer esta constante.
 */
export const FM_SYNTH_PROCESSOR_NAME = 'fm-synth-processor';

/**
 * Nombre del worklet de sólo prueba de la verificación de Bessel dentro del
 * worklet (§7.1). Vive junto al de producción por la misma razón:
 * `bessel-test-processor.ts` (ámbito del worklet) y la página de arnés
 * (hilo principal) lo importan sin arrastrarse entre sí.
 */
export const FM_BESSEL_TEST_PROCESSOR_NAME = 'fm-bessel-test-processor';
