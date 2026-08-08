import { describe, expect, it } from 'vitest';
import {
  advanceOperator,
  createOperatorState,
  frequencyToIncrement,
  readWavetable,
  resetOperatorPhase,
  setOperatorFrequency,
  SINE_TABLE,
  TABLE_SIZE
} from '../src/index';

/** Un cuarto de ciclo en Q32. */
const QUARTER = 0x4000_0000;

describe('tabla de onda', () => {
  it('cierra el ciclo con un punto de guarda', () => {
    expect(SINE_TABLE).toHaveLength(TABLE_SIZE + 1);
    expect(SINE_TABLE[TABLE_SIZE]).toBe(SINE_TABLE[0]);
  });

  it('lee la sinusoide en los cuartos de ciclo', () => {
    expect(readWavetable(SINE_TABLE, 0)).toBeCloseTo(0, 10);
    expect(readWavetable(SINE_TABLE, QUARTER)).toBeCloseTo(1, 10);
    expect(readWavetable(SINE_TABLE, QUARTER * 2 | 0)).toBeCloseTo(0, 6);
    expect(readWavetable(SINE_TABLE, QUARTER * 3 | 0)).toBeCloseTo(-1, 10);
  });

  it('interpola entre dos puntos de la tabla', () => {
    // Media posición de tabla: el valor cae entre los dos vecinos.
    const halfStep = (0x1_0000_0000 / TABLE_SIZE / 2) | 0;
    const interpolated = readWavetable(SINE_TABLE, halfStep);

    expect(interpolated).toBeGreaterThan(SINE_TABLE[0]);
    expect(interpolated).toBeLessThan(SINE_TABLE[1]);
  });

  it('el desbordamiento del entero es el wrap del ciclo', () => {
    // Una vuelta completa desde cualquier fase vuelve al mismo punto: sumar
    // 2^32 a un entero de 32 bits es la identidad.
    expect(readWavetable(SINE_TABLE, (QUARTER + 0x1_0000_0000) | 0)).toBe(
      readWavetable(SINE_TABLE, QUARTER)
    );
  });
});

describe('acumulador de fase', () => {
  it('avanza por el incremento y devuelve la muestra de la fase anterior', () => {
    const state = createOperatorState();
    state.increment = QUARTER;

    expect(advanceOperator(state)).toBeCloseTo(0, 10);
    expect(state.phase).toBe(QUARTER);
    expect(advanceOperator(state)).toBeCloseTo(1, 10);
    expect(advanceOperator(state)).toBeCloseTo(0, 6);
    expect(advanceOperator(state)).toBeCloseTo(-1, 10);
    expect(state.phase).toBe(0);
  });

  it('el desplazamiento de fase no toca el acumulador', () => {
    // Es modulación de fase, no de frecuencia: un desplazamiento no se integra.
    const modulated = createOperatorState();
    const clean = createOperatorState();
    modulated.increment = 1_000_000;
    clean.increment = 1_000_000;

    for (let i = 0; i < 100; i += 1) {
      advanceOperator(modulated, QUARTER);
      advanceOperator(clean);
    }

    expect(modulated.phase).toBe(clean.phase);
  });

  it('lee desplazado exactamente un cuarto de ciclo', () => {
    const state = createOperatorState();

    expect(advanceOperator(state, QUARTER)).toBeCloseTo(1, 10);
  });

  it('vuelve a cero al resincronizar', () => {
    const state = createOperatorState();
    state.increment = 12_345_678;
    advanceOperator(state);

    resetOperatorPhase(state);

    expect(state.phase).toBe(0);
  });

  it('no acumula error de fase en una nota sostenida (RNF-3)', () => {
    const sampleRate = 48_000;
    const seconds = 60;
    const samples = sampleRate * seconds;

    const state = createOperatorState();
    setOperatorFrequency(state, 440, sampleRate);

    for (let i = 0; i < samples; i += 1) {
      advanceOperator(state);
    }

    // La fase es un entero: después de un minuto es exactamente el producto
    // del incremento por la cantidad de muestras, dando la vuelta. No hay
    // deriva posible, ni siquiera en el último bit.
    const expected = ((state.increment >>> 0) * samples) % 0x1_0000_0000 | 0;

    expect(state.phase).toBe(expected);
  });
});
