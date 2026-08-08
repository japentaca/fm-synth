/**
 * Medición de la frecuencia de un buffer por cruces por cero ascendentes, con
 * interpolación lineal entre las dos muestras que rodean cada cruce.
 *
 * Para una sinusoide es un estimador muy preciso: la curvatura de la señal es
 * nula justo en el cruce, así que la interpolación lineal casi no introduce
 * error. Alcanza de sobra para comprobar afinaciones al cent.
 */
export function estimateFrequency(buffer: Float32Array, sampleRate: number): number {
  let first = Number.NaN;
  let last = Number.NaN;
  let periods = 0;

  for (let i = 1; i < buffer.length; i += 1) {
    const previous = buffer[i - 1];
    const current = buffer[i];

    if (previous < 0 && current >= 0) {
      const crossing = i - 1 + previous / (previous - current);

      if (Number.isNaN(first)) {
        first = crossing;
      } else {
        last = crossing;
        periods += 1;
      }
    }
  }

  if (periods === 0) {
    throw new Error('el buffer no tiene suficientes cruces por cero para medir la frecuencia');
  }

  return (periods * sampleRate) / (last - first);
}

/** Diferencia de afinación entre dos frecuencias, en cents. */
export function centsBetween(from: number, to: number): number {
  return 1200 * Math.log2(to / from);
}

export function peakAmplitude(buffer: Float32Array): number {
  let peak = 0;
  for (const sample of buffer) {
    peak = Math.max(peak, Math.abs(sample));
  }
  return peak;
}
