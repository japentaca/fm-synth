/**
 * Índice de modulación del lazo de realimentación, por profundidad 0–7
 * (RF-13, RF-12).
 *
 * A diferencia de RF-2 —que tiene la verificación espectral de Bessel contra
 * el instrumento de referencia—, RF-13 no fija un valor exacto de hardware:
 * exige que la salida quede acotada a profundidad alta y que el carácter
 * ruidoso del operador realimentado sea audible. Una escala exponencial que
 * duplica el índice a cada paso cumple las dos cosas sin inventar una cifra
 * de precisión que nadie pidió.
 */
const MAX_FEEDBACK_DEPTH = 7;

/** Índice de modulación, en radianes, en la profundidad máxima (7). */
const MAX_FEEDBACK_INDEX = 8 * Math.PI;

function clampDepth(depth: number): number {
  if (!Number.isFinite(depth)) return 0;
  return Math.min(MAX_FEEDBACK_DEPTH, Math.max(0, depth));
}

/**
 * Índice de modulación (radianes) para la profundidad de realimentación del
 * patch. Profundidad 0 es silencio del lazo: ningún desplazamiento de fase.
 */
export function feedbackModulationIndex(depth: number): number {
  const clamped = clampDepth(depth);
  if (clamped <= 0) return 0;

  return MAX_FEEDBACK_INDEX * 2 ** (clamped - MAX_FEEDBACK_DEPTH);
}
