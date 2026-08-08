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
import { createVoice, renderVoiceInto, startVoice, stealVoice } from '../src/voice';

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

  it('un cambio de algoritmo a mitad de nota que devuelve la realimentación al mismo operador no arrastra el historial congelado de cuando la perdió', () => {
    // setPatch reafina la voz sin pasar por startVoice (RF-30: no hay una
    // segunda representación que resetear por separado), así que un cambio de
    // algoritmo a mitad de nota es el único punto en que el operador con
    // realimentación puede cambiar sin que nadie limpie su historial.
    const algorithmA = ALGORITHMS[0]; // algoritmo 1: realimentación en el operador 5
    const algorithmB = ALGORITHMS[3]; // algoritmo 4: realimentación en el operador 3

    const patchA = createDefaultPatch();
    patchA.algorithm = 1;
    patchA.feedback = 7;
    for (const operator of patchA.operators) operator.outputLevel = 0;
    patchA.operators[algorithmA.feedbackOperator].outputLevel = 99;

    const patchB = createDefaultPatch();
    patchB.algorithm = 4;
    patchB.feedback = 7;
    for (const operator of patchB.operators) operator.outputLevel = 0;
    // El operador 5 sigue sonando bajo B, pero B realimenta el operador 3:
    // el 5 no se automodula mientras B está vigente.
    patchB.operators[algorithmA.feedbackOperator].outputLevel = 99;

    const voice = createVoice();
    startVoice(voice, patchA, NOTE, 100, SAMPLE_RATE, 1);

    const scratch = new Float32Array(1);
    for (let i = 0; i < 200; i += 1) {
      renderVoiceInto(voice, patchA, SAMPLE_RATE, scratch);
    }

    // Se acumuló historial no trivial en el operador 5 mientras tuvo el lazo.
    expect(voice.feedbackHistory1[algorithmA.feedbackOperator]).not.toBe(0);

    for (let i = 0; i < 200; i += 1) {
      renderVoiceInto(voice, patchB, SAMPLE_RATE, scratch);
    }

    // Bajo el algoritmo 4 el operador 5 perdió el lazo: nadie vuelve a tocar
    // su historial, así que sigue congelado en lo que tenía, no en cero.
    expect(voice.lastFeedbackOperator).toBe(algorithmB.feedbackOperator);
    expect(voice.feedbackHistory1[algorithmA.feedbackOperator]).not.toBe(0);

    renderVoiceInto(voice, patchA, SAMPLE_RATE, scratch);

    // Al volver al algoritmo 1 el operador 5 recupera el lazo: su historial se
    // resetea antes de usarse, así que tras una sola muestra el "hace dos
    // muestras" del par ya es 0 en vez del valor congelado de 200 muestras
    // atrás.
    expect(voice.lastFeedbackOperator).toBe(algorithmA.feedbackOperator);
    expect(voice.feedbackHistory2[algorithmA.feedbackOperator]).toBe(0);
  });

  it('un robo de voz que dispara la nota pendiente a mitad de bloque resincroniza lastFeedbackOperator en vez de dejarlo en -1', () => {
    // El apagado del robo siempre corre a la velocidad más rápida de la
    // tabla (`beginStealFade`), así que tarda un número fijo de muestras que
    // no es múltiplo de 128: `startVoice` se dispara a mitad del bucle de
    // `renderVoiceInto`, no en un borde de bloque.
    const { patch } = soloFeedbackPatch(1, 7); // feedbackOperator = 5
    const voice = createVoice();
    startVoice(voice, patch, NOTE, 100, SAMPLE_RATE, 1);

    const block = new Float32Array(128);
    renderVoiceInto(voice, patch, SAMPLE_RATE, block);

    // Historial no trivial antes de robar la voz.
    expect(voice.feedbackHistory1[5]).not.toBe(0);

    stealVoice(voice, patch, SAMPLE_RATE, NOTE + 1, 100, 2);

    let blocksRendered = 0;
    while (voice.stealing && blocksRendered < 10) {
      renderVoiceInto(voice, patch, SAMPLE_RATE, block);
      blocksRendered += 1;
    }

    // El robo tiene que haber completado dentro de esta prueba: si no, el
    // resto de la aserción no ejercita el escenario.
    expect(voice.stealing).toBe(false);

    // `startVoice`, disparado a mitad del bucle que acaba de correr, deja
    // `lastFeedbackOperator` en -1 momentáneamente; la resincronización al
    // final de `renderVoiceInto` tiene que dejarlo de nuevo en el operador
    // vigente, no en ese -1 transitorio.
    expect(voice.lastFeedbackOperator).toBe(5);

    // Si `lastFeedbackOperator` se hubiera quedado en -1, este bloque
    // volvería a poner en cero el historial que la nota robada ya reconstruyó
    // desde que arrancó, en vez de seguir acumulándolo.
    renderVoiceInto(voice, patch, SAMPLE_RATE, block);
    expect(voice.feedbackHistory1[5]).not.toBe(0);
    expect(voice.feedbackHistory2[5]).not.toBe(0);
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

describe('la profundidad de realimentación no depende de cuántos otros operadores están activos (RF-13, RNF-2)', () => {
  it('el historial de realimentación del operador con el lazo es idéntico solo o junto a los otros cinco al máximo', () => {
    // El headroom de RNF-2 (voice.ts, `tuneVoice`/`renderVoiceInto`) acota la
    // SALIDA de la voz para que la suma de operadores no exceda la cota; no
    // debe tocar lo que `feedbackHistory1/2` captura para la automodulación
    // del operador con el lazo (RF-13), o la profundidad de realimentación
    // percibida variaría con un parámetro —cuántos operadores ajenos están
    // encendidos— que `patch.feedback` no controla.
    const algorithm = ALGORITHMS[0]; // algoritmo 1: realimentación en el operador 5
    const feedbackOp = algorithm.feedbackOperator;

    const solo = createDefaultPatch();
    solo.algorithm = 1;
    solo.feedback = 7;
    for (const operator of solo.operators) operator.outputLevel = 0;
    solo.operators[feedbackOp].outputLevel = 99;

    // Mismo operador con el lazo, mismo nivel, pero con los otros cinco
    // también al máximo: activa el headroom (6 operadores activos).
    const crowded = createDefaultPatch();
    crowded.algorithm = 1;
    crowded.feedback = 7;
    for (const operator of crowded.operators) operator.outputLevel = 99;

    const soloVoice = createVoice();
    startVoice(soloVoice, solo, NOTE, 100, SAMPLE_RATE, 1);

    const crowdedVoice = createVoice();
    startVoice(crowdedVoice, crowded, NOTE, 100, SAMPLE_RATE, 1);

    const scratch = new Float32Array(1);
    for (let i = 0; i < 200; i += 1) {
      renderVoiceInto(soloVoice, solo, SAMPLE_RATE, scratch);
      renderVoiceInto(crowdedVoice, crowded, SAMPLE_RATE, scratch);
    }

    // El headroom de `crowdedVoice` es menor que 1 (6 operadores activos) y
    // sin embargo su historial de realimentación coincide con el de la voz
    // solista, cuyo headroom es 1: la automodulación no lo hereda.
    expect(crowdedVoice.headroom).toBeLessThan(1);
    expect(soloVoice.headroom).toBe(1);
    expect(crowdedVoice.feedbackHistory1[feedbackOp]).toBeCloseTo(soloVoice.feedbackHistory1[feedbackOp], 5);
    expect(crowdedVoice.feedbackHistory2[feedbackOp]).toBeCloseTo(soloVoice.feedbackHistory2[feedbackOp], 5);
  });
});
