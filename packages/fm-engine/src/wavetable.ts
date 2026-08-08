/**
 * Tabla de onda y lectura por fase Q32 (AD-8).
 *
 * La fase es un entero de 32 bits con signo: los 11 bits altos eligen la
 * posición en la tabla y los 21 restantes son la fracción con la que se
 * interpola. El desbordamiento del entero es exactamente el wrap del ciclo, así
 * que no hay ninguna comparación ni módulo en el camino de audio (AD-6).
 */

export const TABLE_BITS = 11;
export const TABLE_SIZE = 1 << TABLE_BITS;

const INDEX_SHIFT = 32 - TABLE_BITS;

/** 2^-32: lleva la parte fraccionaria de la fase al intervalo [0, 1). */
const FRACTION_SCALE = 1 / 0x1_0000_0000;

/**
 * La tabla lleva un punto de guarda al final que repite el primero: así la
 * interpolación lee `i` e `i + 1` sin enmascarar el índice en cada muestra.
 */
export function createSineTable(): Float32Array {
  const table = new Float32Array(TABLE_SIZE + 1);

  for (let i = 0; i < TABLE_SIZE; i += 1) {
    table[i] = Math.sin((2 * Math.PI * i) / TABLE_SIZE);
  }
  table[TABLE_SIZE] = table[0];

  return table;
}

/** Única instancia, construida al importar el módulo: el camino de audio no reserva memoria (RNF-4). */
export const SINE_TABLE = createSineTable();

/** Lee la tabla en la fase Q32 dada, interpolando linealmente entre dos puntos. */
export function readWavetable(table: Float32Array, phase: number): number {
  const index = phase >>> INDEX_SHIFT;
  const fraction = ((phase << TABLE_BITS) >>> 0) * FRACTION_SCALE;

  const current = table[index];
  const next = table[index + 1];

  return current + (next - current) * fraction;
}
