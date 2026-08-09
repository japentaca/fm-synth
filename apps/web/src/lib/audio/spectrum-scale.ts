/**
 * Mapeos puros de bin de FFT a posición en pantalla para el analizador de
 * espectro (RF-28). Sin estado y sin canvas: se testean en Node y los usa
 * `SpectrumAnalyzer.svelte` para dibujar lo que ya calculó el `AnalyserNode`
 * nativo — no reimplementan la FFT, sólo la traducen a coordenadas.
 */

/** Frecuencia (Hz) del bin `index` de un `AnalyserNode` con `fftSize` dado. */
export function binFrequencyHz(index: number, fftSize: number, sampleRate: number): number {
  return (index * sampleRate) / fftSize;
}

/**
 * Posición horizontal (0..width) de `frequencyHz` en una escala logarítmica
 * entre `minFrequencyHz` y `maxFrequencyHz`. Frecuencias fuera de rango se
 * recortan a los extremos, no se extrapolan fuera del lienzo.
 */
export function frequencyToX(
  frequencyHz: number,
  minFrequencyHz: number,
  maxFrequencyHz: number,
  width: number
): number {
  const logSpan = Math.log10(maxFrequencyHz / minFrequencyHz);
  // `minFrequencyHz <= 0` (p.ej. 0, el propio piso de `binFrequencyHz`) hace
  // que `maxFrequencyHz / minFrequencyHz` sea `Infinity`, y `Infinity > 0` es
  // `true` — sin el chequeo de finitud, ese caso pasaba la guarda y el
  // `Infinity/Infinity` de más abajo devolvía `NaN` en vez de recortar.
  if (!(Number.isFinite(logSpan) && logSpan > 0)) return 0;

  // Sólo NaN se trata como dato inválido (al piso). ±Infinity son valores
  // fuera de rango legítimos y deben recortarse por el camino normal —
  // Math.min/Math.max ya los manda al extremo correcto sin ayuda.
  const safeFrequency = Number.isNaN(frequencyHz) ? minFrequencyHz : frequencyHz;
  const clamped = Math.min(maxFrequencyHz, Math.max(minFrequencyHz, safeFrequency));
  const fraction = Math.log10(clamped / minFrequencyHz) / logSpan;
  return fraction * width;
}

/**
 * Posición vertical (0..height) de `db` entre `minDb` y `maxDb`, con el eje
 * invertido: el nivel más alto queda arriba (`y` menor), como espera un
 * canvas. `-Infinity` (silencio, el valor real que devuelve
 * `getFloatFrequencyData` para un bin sin energía) se recorta al piso en vez
 * de propagarse como una coordenada no numérica.
 */
export function decibelsToY(db: number, minDb: number, maxDb: number, height: number): number {
  const span = maxDb - minDb;
  if (!(span > 0)) return height;

  // Sólo NaN es dato inválido (al piso). `+Infinity` es una lectura por
  // encima del rango representable — debe recortar arriba (`maxDb`), no
  // desaparecer abajo: Math.min/Math.max ya lo manda al extremo correcto.
  const safeDb = Number.isNaN(db) ? minDb : db;
  const clamped = Math.min(maxDb, Math.max(minDb, safeDb));
  const fraction = (clamped - minDb) / span;
  return (1 - fraction) * height;
}
