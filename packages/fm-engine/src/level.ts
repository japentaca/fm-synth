/**
 * Nivel de salida del operador (0–99) a ganancia lineal, por una curva no
 * lineal en dB (RF-5).
 */

/**
 * Por debajo del paso 20 la curva del instrumento de referencia no es una
 * recta: cae más rápido, y esa tabla es la que define el comportamiento de los
 * niveles bajos. De 20 en adelante avanza de a un paso por unidad.
 */
const LOW_LEVEL_TABLE = [
  0, 5, 9, 13, 17, 20, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 42, 43, 45, 46
];

const LOW_LEVEL_LIMIT = LOW_LEVEL_TABLE.length;

/** Escala interna del nivel, más fina que el 0–99 que ve el usuario. */
export const MAX_SCALED_LEVEL = 127;

/** Un paso de la escala interna, en decibeles. */
export const DB_PER_STEP = 0.75;

export const MAX_OUTPUT_LEVEL = 99;

function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(MAX_OUTPUT_LEVEL, Math.max(0, Math.round(level)));
}

/** Nivel 0–99 a la escala interna 0–127. */
export function scaleOutputLevel(level: number): number {
  const clamped = clampLevel(level);
  return clamped < LOW_LEVEL_LIMIT ? LOW_LEVEL_TABLE[clamped] : 28 + clamped;
}

/**
 * Ganancia lineal de un nivel ya en la escala interna. Admite valores
 * continuos: la envolvente se mueve entre pasos, no de paso en paso (AD-12).
 *
 * El nivel máximo es ganancia 1 y el nivel 0 es silencio exacto: un operador
 * apagado no aporta un residuo inaudible pero distinto de cero.
 */
export function scaledLevelToGain(scaled: number): number {
  if (scaled <= 0) return 0;

  return 10 ** (((scaled - MAX_SCALED_LEVEL) * DB_PER_STEP) / 20);
}

/** Ganancia lineal del nivel de salida 0–99 del operador (RF-5). */
export function outputLevelToGain(level: number): number {
  return scaledLevelToGain(scaleOutputLevel(level));
}

function clampGain(gain: number): number {
  if (!Number.isFinite(gain)) return 0;
  return Math.min(1, Math.max(0, gain));
}

/**
 * Inversa continua de `scaledLevelToGain`: ganancia lineal a la escala
 * interna 0–127. La curva es logarítmica (dB por paso), así que un paso
 * lineal en `outputLevel` no es un paso audible parejo — suavizar un cambio
 * de nivel en el dominio de la ganancia, no en el del parámetro crudo,
 * requiere poder ir y volver entre los dos dominios (RF-24, AD-18).
 */
export function gainToScaledLevel(gain: number): number {
  const clamped = clampGain(gain);
  if (clamped <= 0) return 0;

  return MAX_SCALED_LEVEL + (20 * Math.log10(clamped)) / DB_PER_STEP;
}

/**
 * Inversa continua de `scaleOutputLevel`: interpola dentro de la tabla de
 * niveles bajos en vez de saltar de paso en paso, igual que
 * `scaledLevelToGain` admite valores continuos del lado de la ganancia.
 */
function scaledLevelToOutputLevel(scaled: number): number {
  if (scaled <= 0) return 0;

  const lowHighBoundary = 28 + (LOW_LEVEL_LIMIT - 1);
  if (scaled >= lowHighBoundary) {
    return Math.min(MAX_OUTPUT_LEVEL, scaled - 28);
  }

  for (let level = 1; level < LOW_LEVEL_LIMIT; level += 1) {
    if (scaled <= LOW_LEVEL_TABLE[level]) {
      const lower = LOW_LEVEL_TABLE[level - 1];
      const upper = LOW_LEVEL_TABLE[level];
      const fraction = upper === lower ? 0 : (scaled - lower) / (upper - lower);
      return level - 1 + fraction;
    }
  }

  return LOW_LEVEL_LIMIT - 1;
}

/** Inversa continua de `outputLevelToGain`: ganancia lineal a nivel de salida 0–99. */
export function gainToOutputLevel(gain: number): number {
  return scaledLevelToOutputLevel(gainToScaledLevel(gain));
}
