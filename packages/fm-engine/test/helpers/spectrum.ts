/**
 * Amplitud de una única componente de frecuencia de `buffer`, por correlación
 * directa con un seno y un coseno de esa frecuencia (un DFT de un solo bin).
 * Exacta —sin fuga espectral— cuando `frequency` cae en un múltiplo entero de
 * la resolución `sampleRate / buffer.length`; la verificación de Bessel
 * (RNF-1) elige `fc` y `fm` enteros con un buffer de un segundo justamente
 * para que eso valga para todas las bandas laterales a la vez.
 */
export function magnitudeAt(buffer: Float64Array, sampleRate: number, frequency: number): number {
  const n = buffer.length;
  if (n === 0) {
    throw new RangeError('magnitudeAt necesita un buffer no vacío');
  }

  let real = 0;
  let imag = 0;

  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * frequency * i) / sampleRate;
    real += buffer[i] * Math.cos(angle);
    imag += buffer[i] * Math.sin(angle);
  }

  return (2 / n) * Math.sqrt(real * real + imag * imag);
}

/** Diferencia entre dos amplitudes, en decibelios. */
export function amplitudeErrorDb(measured: number, expected: number): number {
  return 20 * Math.log10(measured / expected);
}
