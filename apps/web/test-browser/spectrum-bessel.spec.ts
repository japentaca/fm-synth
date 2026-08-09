import { expect, test } from '@playwright/test';
import { binFrequencyHz } from '../src/lib/audio/spectrum-scale';

/**
 * RF-28, criterio de aceptación: "sirve para observar las bandas laterales
 * de RNF-1 sobre un patch de dos operadores". El motor de producción
 * todavía no enruta un operador a otro (RF-11 pendiente — ver el comentario
 * "Mezcla provisional" en `packages/fm-engine/src/voice.ts`), así que un
 * patch de dos operadores armado en el editor de hoy no modula de verdad: no
 * hay ninguna señal real con bandas laterales que el analizador de
 * producción pueda mostrar todavía. Ese vacío es de RF-11, no de este
 * componente — está documentado en `docs/reviews/e8aa483f-1127-4b2b-a51e-00adafb2c7a4.md`.
 *
 * Lo que SÍ es responsabilidad de esta historia, y lo que este test verifica:
 * que el mecanismo del analizador (un `AnalyserNode` nativo, `binFrequencyHz`
 * para ubicar cada bin) efectivamente pone en pantalla las bandas laterales
 * cuando la señal de entrada las tiene de verdad — usando la misma
 * construcción de sólo prueba que ya sanciona la verificación de RNF-1
 * (`FmBesselTestProcessor`), no una reimplementación paralela.
 *
 * No se compara contra la amplitud de Bessel con la tolerancia de ±0.5dB de
 * RNF-1 (eso ya lo hace `worklet-parity.spec.ts` sobre el buffer de muestras
 * crudo, sin ventana): `AnalyserNode.getFloatFrequencyData` aplica una
 * ventana (Blackman) y no es comparable en términos absolutos a una
 * correlación DFT exacta. Este test verifica algo más modesto pero
 * suficiente para "sirve para observar": que cada banda lateral esperada es
 * un pico, claramente por encima de la energía entre bandas — y sólo para
 * los primeros tres órdenes (n=0,1,2), donde la amplitud de Bessel es lo
 * bastante alta como para no confundirse con la fuga espectral de la
 * ventana sobre las bandas vecinas más fuertes.
 */

const SAMPLE_RATE = 48_000;
const CARRIER_HZ = 1_000;
const MODULATOR_HZ = 137;
const MODULATION_INDEX = 2;
const FFT_SIZE = 4_096;
const PEAK_MARGIN_DB = 3;

interface SpectrumSnapshot {
  sampleRate: number;
  fftSize: number;
  magnitudesDb: number[];
}

interface Harness {
  renderBesselSpectrumSnapshot(
    sampleRate: number,
    carrierHz: number,
    modulatorHz: number,
    modulationIndex: number,
    fftSize: number
  ): Promise<SpectrumSnapshot>;
}

function magnitudeNearHz(snapshot: SpectrumSnapshot, targetHz: number): number {
  const centerBin = Math.round((targetHz * snapshot.fftSize) / snapshot.sampleRate);
  let peak = Number.NEGATIVE_INFINITY;
  for (let offset = -1; offset <= 1; offset += 1) {
    const bin = centerBin + offset;
    const value = snapshot.magnitudesDb[bin];
    if (bin >= 0 && value !== undefined && value > peak) peak = value;
  }
  return peak;
}

test('el mecanismo del analizador (AnalyserNode + binFrequencyHz) muestra picos en las bandas laterales de RNF-1 cuando la señal de entrada las tiene de verdad', async ({
  page
}) => {
  await page.goto('/dev/worklet-harness');
  await page.waitForFunction(() => window.__fmSynthHarness !== undefined);

  const snapshot = await page.evaluate(
    async ({ sampleRate, carrierHz, modulatorHz, modulationIndex, fftSize }) =>
      (window.__fmSynthHarness as unknown as Harness).renderBesselSpectrumSnapshot(
        sampleRate,
        carrierHz,
        modulatorHz,
        modulationIndex,
        fftSize
      ),
    { sampleRate: SAMPLE_RATE, carrierHz: CARRIER_HZ, modulatorHz: MODULATOR_HZ, modulationIndex: MODULATION_INDEX, fftSize: FFT_SIZE }
  );

  expect(snapshot.magnitudesDb.length).toBeGreaterThan(0);
  // `binFrequencyHz` es la misma función que usa `SpectrumAnalyzer.svelte`
  // para ubicar cada bin en pantalla — este test la ejercita contra datos
  // reales de `AnalyserNode`, no sólo con entradas sintéticas.
  expect(binFrequencyHz(1, snapshot.fftSize, snapshot.sampleRate)).toBeCloseTo(snapshot.sampleRate / snapshot.fftSize, 6);

  for (let n = 0; n <= 2; n += 1) {
    const peakHz = CARRIER_HZ + n * MODULATOR_HZ;
    const gapHz = CARRIER_HZ + (n + 0.5) * MODULATOR_HZ;
    const peakDb = magnitudeNearHz(snapshot, peakHz);
    const gapDb = magnitudeNearHz(snapshot, gapHz);
    expect(peakDb, `banda +${n} (${peakHz} Hz) debería ser un pico frente al hueco de ${gapHz} Hz`).toBeGreaterThan(
      gapDb + PEAK_MARGIN_DB
    );

    if (n > 0) {
      const negPeakHz = CARRIER_HZ - n * MODULATOR_HZ;
      const negGapHz = CARRIER_HZ - (n - 0.5) * MODULATOR_HZ;
      const negPeakDb = magnitudeNearHz(snapshot, negPeakHz);
      const negGapDb = magnitudeNearHz(snapshot, negGapHz);
      expect(
        negPeakDb,
        `banda -${n} (${negPeakHz} Hz) debería ser un pico frente al hueco de ${negGapHz} Hz`
      ).toBeGreaterThan(negGapDb + PEAK_MARGIN_DB);
    }
  }
});
