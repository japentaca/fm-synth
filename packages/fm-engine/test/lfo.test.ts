import { createDefaultPatch, type LfoSpec } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  advanceLfo,
  createEngine,
  createLfoState,
  lfoAmplitudeGain,
  lfoDelaySeconds,
  lfoFrequencyHz,
  lfoPitchRatio,
  MAX_AMPLITUDE_MOD_SENS,
  MAX_LFO_DELAY,
  MAX_LFO_SPEED,
  MAX_PITCH_MOD_SENS,
  renderBlocks,
  startLfo,
  type LfoState
} from '../src/index';
import { createVoice, renderVoiceInto, startVoice } from '../src/voice';
import { estimateFrequency, peakAmplitude } from './helpers/measure';

const SAMPLE_RATE = 48_000;
const NOTE = 69; // A4

/** Un cuarto de ciclo en Q32, igual convención que operator.test.ts. */
const QUARTER = 0x4000_0000;

/** Estado de LFO listo para leer la forma pura, sin retardo ni rampa de entrada. */
function rawState(increment: number): LfoState {
  const state = createLfoState();
  state.increment = increment;
  state.fadeIn = 1;
  return state;
}

describe('mapeo de velocidad y retardo (RF-18)', () => {
  it('la velocidad crece monótonamente de 0 a 99', () => {
    let previous = lfoFrequencyHz(0);
    for (let speed = 1; speed <= MAX_LFO_SPEED; speed += 1) {
      const hz = lfoFrequencyHz(speed);
      expect(hz).toBeGreaterThan(previous);
      previous = hz;
    }
  });

  it('el retardo crece monótonamente de 0 a 99, y en 0 no hay espera', () => {
    expect(lfoDelaySeconds(0)).toBe(0);

    let previous = 0;
    for (let delay = 1; delay <= MAX_LFO_DELAY; delay += 1) {
      const seconds = lfoDelaySeconds(delay);
      expect(seconds).toBeGreaterThan(previous);
      previous = seconds;
    }
  });
});

describe('las seis formas de onda (RF-18)', () => {
  it('triangular: -1 en fase 0, sube a 1 en el cuarto de ciclo, baja a -1 al completarlo', () => {
    const state = rawState(QUARTER);

    expect(advanceLfo(state, 'triangle')).toBeCloseTo(-1, 10);
    expect(advanceLfo(state, 'triangle')).toBeCloseTo(0, 10);
    expect(advanceLfo(state, 'triangle')).toBeCloseTo(1, 10);
    expect(advanceLfo(state, 'triangle')).toBeCloseTo(0, 10);
    expect(advanceLfo(state, 'triangle')).toBeCloseTo(-1, 10);
  });

  it('diente ascendente: rampa monótona de -1 a 1, con salto de vuelta a -1 al completar el ciclo', () => {
    const state = rawState(QUARTER);

    const values = [0, 1, 2, 3, 4].map(() => advanceLfo(state, 'saw-up'));

    expect(values[0]).toBeCloseTo(-1, 10);
    expect(values[1]).toBeGreaterThan(values[0]);
    expect(values[2]).toBeGreaterThan(values[1]);
    expect(values[3]).toBeGreaterThan(values[2]);
    expect(values[4]).toBeCloseTo(-1, 10);
    expect(values[4]).toBeLessThan(values[3]);
  });

  it('diente descendente: rampa monótona de 1 a -1, con salto de vuelta a 1 al completar el ciclo', () => {
    const state = rawState(QUARTER);

    const values = [0, 1, 2, 3, 4].map(() => advanceLfo(state, 'saw-down'));

    expect(values[0]).toBeCloseTo(1, 10);
    expect(values[1]).toBeLessThan(values[0]);
    expect(values[2]).toBeLessThan(values[1]);
    expect(values[3]).toBeLessThan(values[2]);
    expect(values[4]).toBeCloseTo(1, 10);
    expect(values[4]).toBeGreaterThan(values[3]);
  });

  it('cuadrada: +1 en la primera mitad del ciclo, -1 en la segunda', () => {
    const state = rawState(QUARTER);

    expect(advanceLfo(state, 'square')).toBe(1);
    expect(advanceLfo(state, 'square')).toBe(1);
    expect(advanceLfo(state, 'square')).toBe(-1);
    expect(advanceLfo(state, 'square')).toBe(-1);
  });

  it('senoidal: coincide con la tabla de onda ya verificada (operator.test.ts)', () => {
    const state = rawState(QUARTER);

    expect(advanceLfo(state, 'sine')).toBeCloseTo(0, 10);
    expect(advanceLfo(state, 'sine')).toBeCloseTo(1, 10);
    expect(advanceLfo(state, 'sine')).toBeCloseTo(0, 6);
    expect(advanceLfo(state, 'sine')).toBeCloseTo(-1, 10);
  });

  it('sample & hold: sostiene un valor por ciclo y sortea uno nuevo determinista al empezar el siguiente (RNF-3)', () => {
    const state = rawState(QUARTER);

    const cycle1 = [0, 1, 2, 3].map(() => advanceLfo(state, 'sample-hold'));
    const cycle2 = [0, 1, 2, 3].map(() => advanceLfo(state, 'sample-hold'));

    expect(cycle1.every((value) => value === cycle1[0])).toBe(true);
    expect(cycle2.every((value) => value === cycle2[0])).toBe(true);
    expect(cycle2[0]).not.toBe(cycle1[0]);

    // Misma semilla, misma secuencia: no es `Math.random()` (RNF-3).
    const replay = rawState(QUARTER);
    for (let i = 0; i < 4; i += 1) advanceLfo(replay, 'sample-hold');
    expect(advanceLfo(replay, 'sample-hold')).toBe(cycle2[0]);
  });

  it('sample & hold: el primer ciclo de una voz nueva ya sostiene un valor sorteado, no el 0 de fábrica', () => {
    const fresh = createLfoState();
    fresh.increment = QUARTER;
    fresh.fadeIn = 1;

    expect(advanceLfo(fresh, 'sample-hold')).not.toBe(0);
  });

  it('una forma no reconocida no hereda en silencio el comportamiento de sample & hold: cae a senoidal', () => {
    const state = rawState(QUARTER);
    const invalidWave = 'not-a-real-wave' as unknown as Parameters<typeof advanceLfo>[1];

    expect(advanceLfo(state, invalidWave)).toBeCloseTo(0, 10);
    expect(advanceLfo(state, invalidWave)).toBeCloseTo(1, 10);
  });
});

describe('sincronización del LFO al inicio de nota (RF-19)', () => {
  function phaseAtSecondNoteOn(sync: boolean, framesBeforeRetrigger: number): number {
    const patch = createDefaultPatch();
    patch.lfo = { ...patch.lfo, sync, speed: 70, delay: 0 };

    const voice = createVoice();
    startVoice(voice, patch, NOTE, 100, SAMPLE_RATE, 1);

    const scratch = new Float32Array(1);
    for (let i = 0; i < framesBeforeRetrigger; i += 1) {
      renderVoiceInto(voice, patch, SAMPLE_RATE, scratch);
    }

    startVoice(voice, patch, NOTE, 100, SAMPLE_RATE, 2);
    return voice.lfo.phase;
  }

  it('con sync activo, dos notas disparadas en instantes distintos arrancan en la misma fase', () => {
    expect(phaseAtSecondNoteOn(true, 500)).toBe(phaseAtSecondNoteOn(true, 1300));
  });

  it('con sync inactivo, la fase sigue corriendo libre: dos notas en instantes distintos no coinciden', () => {
    expect(phaseAtSecondNoteOn(false, 500)).not.toBe(phaseAtSecondNoteOn(false, 1300));
  });
});

describe('el retardo pospone la entrada del LFO sin alterar su velocidad (RF-18)', () => {
  it('el incremento de fase (la velocidad) no depende del retardo', () => {
    const state1 = createLfoState();
    const state2 = createLfoState();
    const base = createDefaultPatch().lfo;

    startLfo(state1, { ...base, speed: 60, delay: 0 }, SAMPLE_RATE);
    startLfo(state2, { ...base, speed: 60, delay: 99 }, SAMPLE_RATE);

    expect(state1.increment).toBe(state2.increment);
  });

  it('mientras el retardo transcurre no hay modulación, y termina apenas transcurre', () => {
    const smallSampleRate = 8000;
    const spec: LfoSpec = { ...createDefaultPatch().lfo, speed: 40, delay: 10, wave: 'square' };

    const state = createLfoState();
    startLfo(state, spec, smallSampleRate);

    const delayFrames = Math.ceil(state.delayFramesRemaining);
    expect(delayFrames).toBeGreaterThan(0);

    for (let i = 0; i < delayFrames; i += 1) {
      expect(advanceLfo(state, spec.wave)).toBeCloseTo(0, 10);
    }
    expect(Math.abs(advanceLfo(state, spec.wave))).toBeGreaterThan(0);
  });

  it('con retardo 0 el LFO ya está a profundidad plena desde la primera muestra', () => {
    const spec: LfoSpec = { ...createDefaultPatch().lfo, speed: 40, delay: 0, wave: 'square' };
    const state = createLfoState();
    startLfo(state, spec, SAMPLE_RATE);

    expect(state.fadeIn).toBe(1);
    expect(advanceLfo(state, spec.wave)).toBe(1);
  });
});

describe('sensibilidad a la modulación de tono, global a la voz (RF-20)', () => {
  it('con sensibilidad 0 no hay desviación de tono, sea cual sea la profundidad', () => {
    expect(lfoPitchRatio(1, 99, 0)).toBe(1);
    expect(lfoPitchRatio(-1, 99, 0)).toBe(1);
  });

  it('una sensibilidad mayor produce una desviación mayor, monótonamente, de 0 a 7', () => {
    let previous = 0;
    for (let sens = 0; sens <= MAX_PITCH_MOD_SENS; sens += 1) {
      const deviation = Math.abs(Math.log2(lfoPitchRatio(1, 99, sens)));
      expect(deviation).toBeGreaterThanOrEqual(previous);
      previous = deviation;
    }
    expect(previous).toBeGreaterThan(0);
  });

  it('los dos sentidos del LFO desvían la afinación en sentidos opuestos', () => {
    expect(lfoPitchRatio(1, 99, 7)).toBeGreaterThan(1);
    expect(lfoPitchRatio(-1, 99, 7)).toBeLessThan(1);
  });

  it('profundidad o sensibilidad no numéricas o fuera de rango no producen NaN (RNF-4)', () => {
    expect(Number.isFinite(lfoPitchRatio(1, Number.NaN, 7))).toBe(true);
    expect(Number.isFinite(lfoPitchRatio(1, 99, Number.NaN))).toBe(true);
    expect(Number.isFinite(lfoPitchRatio(1, 500, 50))).toBe(true);
    expect(lfoPitchRatio(1, 500, 50)).toBeCloseTo(lfoPitchRatio(1, 99, 7), 10);
  });
});

describe('sensibilidad a la modulación de amplitud, por operador (RF-17)', () => {
  it('con sensibilidad 0 la ganancia no cambia, sea cual sea la profundidad', () => {
    expect(lfoAmplitudeGain(-1, 99, 0)).toBe(1);
    expect(lfoAmplitudeGain(1, 99, 0)).toBe(1);
  });

  it('una sensibilidad mayor atenúa más en el valle del LFO, monótonamente, de 0 a 3', () => {
    let previous = 1;
    for (let sens = 0; sens <= MAX_AMPLITUDE_MOD_SENS; sens += 1) {
      const gain = lfoAmplitudeGain(-1, 99, sens);
      expect(gain).toBeLessThanOrEqual(previous);
      previous = gain;
    }
    expect(previous).toBeLessThan(1);
  });

  it('el LFO sólo atenúa: la ganancia nunca sube de 1 ni baja de 0', () => {
    for (let sens = 0; sens <= MAX_AMPLITUDE_MOD_SENS; sens += 1) {
      expect(lfoAmplitudeGain(1, 99, sens)).toBeLessThanOrEqual(1);
      expect(lfoAmplitudeGain(-1, 99, sens)).toBeGreaterThanOrEqual(0);
    }
  });

  it('profundidad o sensibilidad no numéricas o fuera de rango no producen NaN ni ganancia fuera de [0, 1] (RNF-4)', () => {
    expect(Number.isFinite(lfoAmplitudeGain(-1, Number.NaN, 3))).toBe(true);
    expect(Number.isFinite(lfoAmplitudeGain(-1, 99, Number.NaN))).toBe(true);

    const gain = lfoAmplitudeGain(-1, 500, 50);
    expect(Number.isFinite(gain)).toBe(true);
    expect(gain).toBeGreaterThanOrEqual(0);
    expect(gain).toBeLessThanOrEqual(1);
    expect(gain).toBeCloseTo(lfoAmplitudeGain(-1, 99, 3), 10);
  });
});

describe('integración: el LFO en el motor completo', () => {
  it('con profundidades en 0, el patch por defecto no cambia (regresión)', () => {
    const patch = createDefaultPatch();
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(NOTE, 100);

    const output = renderBlocks(engine, 8192);

    expect(estimateFrequency(output, SAMPLE_RATE)).toBeCloseTo(440, 3);
  });

  it('con profundidad y sensibilidad altas, la amplitud renderizada oscila entre ventanas de tiempo (RF-17, RF-18)', () => {
    const patch = createDefaultPatch();
    patch.lfo = { ...patch.lfo, wave: 'square', speed: 99, delay: 0, amplitudeModDepth: 99, pitchModDepth: 0 };
    patch.operators[0].amplitudeModSens = 3;

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(NOTE, 100);
    renderBlocks(engine, 512); // deja asentar la envolvente de amplitud

    const output = renderBlocks(engine, 8192);

    const WINDOW = 64;
    let maxPeak = 0;
    let minPeak = Infinity;
    for (let i = 0; i < output.length; i += WINDOW) {
      const peak = peakAmplitude(output.subarray(i, Math.min(i + WINDOW, output.length)));
      maxPeak = Math.max(maxPeak, peak);
      minPeak = Math.min(minPeak, peak);
    }

    expect(maxPeak).toBeGreaterThan(0.5);
    expect(minPeak).toBeLessThan(0.1);
  });
});
