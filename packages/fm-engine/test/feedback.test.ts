import { ALGORITHMS, createDefaultPatch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  advanceEnvelope,
  advanceOperator,
  createEngine,
  createEnvelopeState,
  createOperatorState,
  feedbackModulationIndex,
  noteToFrequency,
  operatorFrequency,
  outputLevelToGain,
  Q32_PER_RADIAN,
  renderBlocks,
  setOperatorFrequency,
  startEnvelope
} from '../src/index';
import { peakAmplitude } from './helpers/measure';
import { magnitudeAt } from './helpers/spectrum';

const SAMPLE_RATE = 48_000;
const NOTE = 69; // A4

describe('feedbackModulationIndex (RF-12, RF-13)', () => {
  it('profundidad 0 no aplica desplazamiento de fase', () => {
    expect(feedbackModulationIndex(0)).toBe(0);
  });

  it('crece monótonamente de 0 a 7', () => {
    let previous = feedbackModulationIndex(0);
    for (let depth = 1; depth <= 7; depth += 1) {
      const index = feedbackModulationIndex(depth);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
  });

  it('satura fuera del rango 0..7', () => {
    expect(feedbackModulationIndex(10)).toBe(feedbackModulationIndex(7));
    expect(feedbackModulationIndex(-3)).toBe(feedbackModulationIndex(0));
  });
});

/**
 * Aísla el operador con realimentación de `algorithm`: es el único con nivel
 * de salida, así que la salida del motor es exactamente su propia señal, sin
 * la contribución de los otros cinco (mezcla provisional, sin enrutamiento
 * entre operadores todavía — RF-11 llega en su propia historia).
 */
function soloFeedbackPatch(algorithmNumber: number, feedback: number) {
  const algorithm = ALGORITHMS[algorithmNumber - 1];
  const patch = createDefaultPatch();
  patch.algorithm = algorithmNumber;
  patch.feedback = feedback;
  for (const operator of patch.operators) operator.outputLevel = 0;
  patch.operators[algorithm.feedbackOperator].outputLevel = 99;
  return { patch, algorithm };
}

/**
 * Reconstruye, con las mismas piezas de bajo nivel que usa el motor, la señal
 * esperada del operador con realimentación: promedio de sus dos últimas
 * salidas, con retardo de una muestra porque el promedio de la muestra `n` se
 * calcula antes de generar la muestra `n` misma. No llama a `renderVoiceInto`:
 * es una reconstrucción independiente, igual que la verificación de Bessel de
 * RF-2 reconstruye la modulación de fase sin pasar por la voz.
 */
function referenceFeedbackSignal(algorithmNumber: number, feedback: number, samples: number): Float64Array {
  const { patch, algorithm } = soloFeedbackPatch(algorithmNumber, feedback);
  const operatorSpec = patch.operators[algorithm.feedbackOperator];

  const frequency = operatorFrequency(operatorSpec, noteToFrequency(NOTE, patch.transpose));
  const gain = outputLevelToGain(operatorSpec.outputLevel);
  const index = feedbackModulationIndex(feedback);

  const oscillator = createOperatorState();
  setOperatorFrequency(oscillator, frequency, SAMPLE_RATE);

  const envelope = createEnvelopeState();
  startEnvelope(envelope, operatorSpec.envelope, SAMPLE_RATE);

  let history1 = 0;
  let history2 = 0;
  const buffer = new Float64Array(samples);

  for (let i = 0; i < samples; i += 1) {
    const envelopeGain = advanceEnvelope(envelope, operatorSpec.envelope, SAMPLE_RATE);
    const average = (history1 + history2) * 0.5;
    const phaseOffset = average * index * Q32_PER_RADIAN;
    const sample = advanceOperator(oscillator, phaseOffset) * gain * envelopeGain;

    buffer[i] = sample;
    history2 = history1;
    history1 = sample;
  }

  return buffer;
}

describe('el lazo de realimentación reproduce el promedio de las dos últimas salidas con retardo de una muestra (RF-13)', () => {
  it.each([
    [1, 7],
    [4, 5],
    [32, 7]
  ] as const)('algoritmo %i, profundidad %i: coincide muestra a muestra con la reconstrucción independiente', (algorithmNumber, feedback) => {
    const samples = 64;
    const { patch } = soloFeedbackPatch(algorithmNumber, feedback);

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(NOTE, 100);
    const output = renderBlocks(engine, samples);

    const expected = referenceFeedbackSignal(algorithmNumber, feedback, samples);

    for (let i = 0; i < samples; i += 1) {
      expect(output[i]).toBeCloseTo(expected[i], 5);
    }
  });

  it('la primera muestra de la nota no tiene desplazamiento de fase: el historial de realimentación arranca en cero', () => {
    const { patch } = soloFeedbackPatch(1, 7);

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(NOTE, 100);
    const output = renderBlocks(engine, 1);

    // Con oscillatorSync la fase arranca en 0, y sin historial previo el
    // desplazamiento de realimentación también es 0: la primera muestra es la
    // del seno en fase 0, sin importar la profundidad configurada.
    expect(output[0]).toBeCloseTo(0, 5);
  });
});

/**
 * Sintetiza un operador que se automodula, con el promedio de sus dos
 * últimas salidas o sólo con la última — sin envolvente ni ganancia, para
 * aislar el efecto del promediado en sí (comparación directa con la
 * verificación espectral de Bessel de RF-2, que sigue el mismo patrón).
 */
function synthesizeSelfFeedback(
  depth: number,
  useAverage: boolean,
  carrierHz: number,
  samples: number
): Float64Array {
  const operator = createOperatorState();
  setOperatorFrequency(operator, carrierHz, SAMPLE_RATE);
  const index = feedbackModulationIndex(depth);

  let history1 = 0;
  let history2 = 0;
  const buffer = new Float64Array(samples);

  for (let i = 0; i < samples; i += 1) {
    const feedbackSample = useAverage ? (history1 + history2) * 0.5 : history1;
    const phaseOffset = feedbackSample * index * Q32_PER_RADIAN;
    const sample = advanceOperator(operator, phaseOffset);

    buffer[i] = sample;
    history2 = history1;
    history1 = sample;
  }

  return buffer;
}

describe('el promediado de las dos últimas salidas es funcional, no cosmético (RF-13)', () => {
  it('sustituir el promedio por la última muestra cambia de forma medible el espectro del operador realimentado', () => {
    const carrierHz = 1000;
    const withAverage = synthesizeSelfFeedback(7, true, carrierHz, SAMPLE_RATE);
    const lastSampleOnly = synthesizeSelfFeedback(7, false, carrierHz, SAMPLE_RATE);

    // Energía en un puñado de armónicos del portador: el promedio de dos
    // muestras es un filtro paso-bajo de un polo sobre la señal que se
    // realimenta, y atenúa el contenido de alta frecuencia que la última
    // muestra sola deja pasar sin acotar.
    let energyAverage = 0;
    let energyLast = 0;
    for (let harmonic = 2; harmonic <= 10; harmonic += 1) {
      energyAverage += magnitudeAt(withAverage, SAMPLE_RATE, carrierHz * harmonic) ** 2;
      energyLast += magnitudeAt(lastSampleOnly, SAMPLE_RATE, carrierHz * harmonic) ** 2;
    }

    expect(energyAverage).toBeGreaterThan(0);
    expect(energyLast).toBeGreaterThan(0);
    expect(Math.abs(energyAverage - energyLast) / Math.max(energyAverage, energyLast)).toBeGreaterThan(0.05);
  });
});

describe('la salida del operador realimentado permanece acotada en las 32 topologías (RF-13)', () => {
  it.each(ALGORITHMS.map((algorithm, index) => [index + 1, algorithm] as const))(
    'algoritmo %i: profundidad máxima no produce NaN, infinito, ni una salida por encima de la ganancia unitaria',
    (algorithmNumber) => {
      const { patch } = soloFeedbackPatch(algorithmNumber, 7);

      const engine = createEngine({ sampleRate: SAMPLE_RATE });
      engine.setPatch(patch);
      engine.noteOn(NOTE, 100);
      const output = renderBlocks(engine, SAMPLE_RATE / 4);

      for (const sample of output) {
        expect(Number.isFinite(sample)).toBe(true);
      }
      expect(peakAmplitude(output)).toBeLessThanOrEqual(1);
    }
  );
});
