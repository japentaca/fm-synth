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

/**
 * Mayor diferencia entre dos muestras consecutivas. Es la medida de
 * discontinuidad de §7.4: un salto de envolvente aparece acá como un pico muy
 * por encima de lo que la propia oscilación puede producir.
 */
export function maxSampleJump(buffer: Float32Array): number {
  let jump = 0;
  for (let i = 1; i < buffer.length; i += 1) {
    jump = Math.max(jump, Math.abs(buffer[i] - buffer[i - 1]));
  }
  return jump;
}

/** Primera muestra cuya amplitud alcanza el umbral, o -1 si no lo alcanza. */
export function framesUntilAmplitude(buffer: Float32Array, threshold: number): number {
  for (let i = 0; i < buffer.length; i += 1) {
    if (Math.abs(buffer[i]) >= threshold) return i;
  }
  return -1;
}

/** Une varios buffers en uno, para medir continuidad a través de un note-off. */
export function concatBuffers(...buffers: Float32Array[]): Float32Array {
  const total = buffers.reduce((sum, buffer) => sum + buffer.length, 0);
  const joined = new Float32Array(total);

  let offset = 0;
  for (const buffer of buffers) {
    joined.set(buffer, offset);
    offset += buffer.length;
  }

  return joined;
}
