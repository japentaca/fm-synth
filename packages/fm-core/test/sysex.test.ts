import { describe, expect, it } from 'vitest';
import { OPERATOR_COUNT, PATCH_VERSION, SYSEX_VOICE_BYTES, unpackVoice } from '../src/index';

/**
 * Construye los 128 bytes de una voz directamente desde la descripción del
 * formato real de Yamaha (no reutiliza `sysex.ts`): sirve para verificar el
 * decodificador contra una re-derivación independiente del layout de bits,
 * en vez de contra sí mismo.
 */
interface OperatorBytes {
  rates: [number, number, number, number];
  levels: [number, number, number, number];
  breakpointRaw: number;
  leftDepth: number;
  rightDepth: number;
  leftCurveIndex: number; // 0..3
  rightCurveIndex: number; // 0..3
  rateScaling: number; // 0..7
  detuneRaw: number; // 0..14
  amplitudeModSens: number; // 0..3
  velocitySens: number; // 0..7
  outputLevel: number;
  modeBit: number; // 0=ratio, 1=fixed
  coarse: number; // 0..31
  fine: number;
}

interface VoiceBytes {
  /** `operatorBlocks[0]` es el primer bloque de 17 bytes del banco: OP6. */
  operatorBlocks: [
    OperatorBytes,
    OperatorBytes,
    OperatorBytes,
    OperatorBytes,
    OperatorBytes,
    OperatorBytes
  ];
  pitchEgRates: [number, number, number, number];
  pitchEgLevels: [number, number, number, number];
  algorithmRaw: number; // 0..31
  feedback: number; // 0..7
  oscKeySyncBit: number; // 0..1
  lfoSpeed: number;
  lfoDelay: number;
  lfoPitchModDepth: number;
  lfoAmplitudeModDepth: number;
  lfoKeySyncBit: number; // 0..1
  lfoWaveIndex: number; // 0..5
  lfoPitchModSensRaw: number; // 0..7
  transposeRaw: number; // 0..48
  name: string; // hasta 10 caracteres
}

function writeOperatorBlock(data: Uint8Array, base: number, op: OperatorBytes): void {
  data.set(op.rates, base);
  data.set(op.levels, base + 4);
  data[base + 8] = op.breakpointRaw;
  data[base + 9] = op.leftDepth;
  data[base + 10] = op.rightDepth;
  data[base + 11] = (op.leftCurveIndex & 0x3) | ((op.rightCurveIndex & 0x3) << 2);
  data[base + 12] = (op.rateScaling & 0x7) | ((op.detuneRaw & 0xf) << 3);
  data[base + 13] = (op.amplitudeModSens & 0x3) | ((op.velocitySens & 0x7) << 2);
  data[base + 14] = op.outputLevel;
  data[base + 15] = (op.modeBit & 0x1) | ((op.coarse & 0x1f) << 1);
  data[base + 16] = op.fine;
}

function buildVoiceData(voice: VoiceBytes): Uint8Array {
  const data = new Uint8Array(SYSEX_VOICE_BYTES);

  for (let block = 0; block < OPERATOR_COUNT; block += 1) {
    writeOperatorBlock(data, block * 17, voice.operatorBlocks[block]);
  }

  data.set(voice.pitchEgRates, 102);
  data.set(voice.pitchEgLevels, 106);
  data[110] = voice.algorithmRaw & 0x1f;
  data[111] = (voice.feedback & 0x7) | ((voice.oscKeySyncBit & 0x1) << 3);
  data[112] = voice.lfoSpeed;
  data[113] = voice.lfoDelay;
  data[114] = voice.lfoPitchModDepth;
  data[115] = voice.lfoAmplitudeModDepth;
  data[116] =
    (voice.lfoKeySyncBit & 0x1) |
    ((voice.lfoWaveIndex & 0x7) << 1) |
    ((voice.lfoPitchModSensRaw & 0x7) << 4);
  data[117] = voice.transposeRaw;

  for (let i = 0; i < 10; i += 1) {
    data[118 + i] = i < voice.name.length ? voice.name.charCodeAt(i) : 0x20;
  }

  return data;
}

function operatorAt(block: number, overrides: Partial<OperatorBytes> = {}): OperatorBytes {
  return {
    rates: [block, 50, 50, 50],
    levels: [50, 50, 50, 0],
    breakpointRaw: 39,
    leftDepth: 0,
    rightDepth: 0,
    leftCurveIndex: 0,
    rightCurveIndex: 0,
    rateScaling: 0,
    detuneRaw: 7,
    amplitudeModSens: 0,
    velocitySens: 0,
    outputLevel: 50,
    modeBit: 0,
    coarse: 1,
    fine: 0,
    ...overrides
  };
}

const BASE_VOICE: VoiceBytes = {
  operatorBlocks: [
    operatorAt(0),
    operatorAt(1),
    operatorAt(2),
    operatorAt(3),
    operatorAt(4),
    operatorAt(5)
  ],
  pitchEgRates: [99, 99, 99, 99],
  pitchEgLevels: [50, 50, 50, 50],
  algorithmRaw: 0,
  feedback: 0,
  oscKeySyncBit: 0,
  lfoSpeed: 35,
  lfoDelay: 0,
  lfoPitchModDepth: 0,
  lfoAmplitudeModDepth: 0,
  lfoKeySyncBit: 0,
  lfoWaveIndex: 0,
  lfoPitchModSensRaw: 0,
  transposeRaw: 24,
  name: 'BASE VOICE'
};

describe('unpackVoice', () => {
  it('invierte el orden de bloques: el bloque 0 del banco es OP6, el bloque 5 es OP1', () => {
    const patch = unpackVoice(buildVoiceData(BASE_VOICE));

    // `operatorAt(block)` deja block en rates[0]: verificamos la inversión
    // completa, no sólo los dos extremos.
    for (let block = 0; block < OPERATOR_COUNT; block += 1) {
      const physicalOp = OPERATOR_COUNT - 1 - block;
      expect(patch.operators[physicalOp].envelope.rates[0]).toBe(block);
    }
  });

  it('desempaqueta modo y coarse compartidos en el byte 15, en sus extremos', () => {
    const voice: VoiceBytes = {
      ...BASE_VOICE,
      operatorBlocks: [
        operatorAt(0, { modeBit: 0, coarse: 0 }),
        operatorAt(1, { modeBit: 1, coarse: 31 }),
        operatorAt(2),
        operatorAt(3),
        operatorAt(4),
        operatorAt(5)
      ]
    };
    const patch = unpackVoice(buildVoiceData(voice));

    // bloque 0 -> OP6 -> operators[5]; bloque 1 -> OP5 -> operators[4]
    expect(patch.operators[5].mode).toBe('ratio');
    expect(patch.operators[5].coarse).toBe(0);
    expect(patch.operators[4].mode).toBe('fixed');
    expect(patch.operators[4].coarse).toBe(31);
  });

  it('desempaqueta detune y rate scaling compartidos en el byte 12, en sus extremos', () => {
    const voice: VoiceBytes = {
      ...BASE_VOICE,
      operatorBlocks: [
        operatorAt(0, { detuneRaw: 0, rateScaling: 7 }),
        operatorAt(1, { detuneRaw: 14, rateScaling: 0 }),
        operatorAt(2),
        operatorAt(3),
        operatorAt(4),
        operatorAt(5)
      ]
    };
    const patch = unpackVoice(buildVoiceData(voice));

    expect(patch.operators[5].detune).toBe(-7);
    expect(patch.operators[5].rateScaling).toBe(7);
    expect(patch.operators[4].detune).toBe(7);
    expect(patch.operators[4].rateScaling).toBe(0);
  });

  it('desempaqueta AMS y KVS compartidos en el byte 13, en sus extremos', () => {
    const voice: VoiceBytes = {
      ...BASE_VOICE,
      operatorBlocks: [
        operatorAt(0, { amplitudeModSens: 0, velocitySens: 7 }),
        operatorAt(1, { amplitudeModSens: 3, velocitySens: 0 }),
        operatorAt(2),
        operatorAt(3),
        operatorAt(4),
        operatorAt(5)
      ]
    };
    const patch = unpackVoice(buildVoiceData(voice));

    expect(patch.operators[5].amplitudeModSens).toBe(0);
    expect(patch.operators[5].velocitySens).toBe(7);
    expect(patch.operators[4].amplitudeModSens).toBe(3);
    expect(patch.operators[4].velocitySens).toBe(0);
  });

  it('desempaqueta las curvas de escalado de nivel compartidas en el byte 11, en sus extremos', () => {
    const voice: VoiceBytes = {
      ...BASE_VOICE,
      operatorBlocks: [
        operatorAt(0, { leftCurveIndex: 0, rightCurveIndex: 3 }),
        operatorAt(1, { leftCurveIndex: 3, rightCurveIndex: 0 }),
        operatorAt(2, { leftCurveIndex: 1, rightCurveIndex: 2 }),
        operatorAt(3, { leftCurveIndex: 2, rightCurveIndex: 1 }),
        operatorAt(4),
        operatorAt(5)
      ]
    };
    const patch = unpackVoice(buildVoiceData(voice));

    expect(patch.operators[5].levelScaling.leftCurve).toBe('lin-');
    expect(patch.operators[5].levelScaling.rightCurve).toBe('lin+');
    expect(patch.operators[4].levelScaling.leftCurve).toBe('lin+');
    expect(patch.operators[4].levelScaling.rightCurve).toBe('lin-');
    expect(patch.operators[3].levelScaling.leftCurve).toBe('exp-');
    expect(patch.operators[3].levelScaling.rightCurve).toBe('exp+');
    expect(patch.operators[2].levelScaling.leftCurve).toBe('exp+');
    expect(patch.operators[2].levelScaling.rightCurve).toBe('exp-');
  });

  it('convierte el punto de quiebre 0-99 a nota MIDI sumando 21 (0 = A-1)', () => {
    const voice: VoiceBytes = {
      ...BASE_VOICE,
      operatorBlocks: [
        operatorAt(0, { breakpointRaw: 0 }),
        operatorAt(1, { breakpointRaw: 99 }),
        operatorAt(2),
        operatorAt(3),
        operatorAt(4),
        operatorAt(5)
      ]
    };
    const patch = unpackVoice(buildVoiceData(voice));

    expect(patch.operators[5].levelScaling.breakpoint).toBe(21);
    expect(patch.operators[4].levelScaling.breakpoint).toBe(120);
  });

  it('desempaqueta feedback y oscillatorSync compartidos en el byte 111, en sus extremos', () => {
    const low = unpackVoice(buildVoiceData({ ...BASE_VOICE, feedback: 0, oscKeySyncBit: 1 }));
    const high = unpackVoice(buildVoiceData({ ...BASE_VOICE, feedback: 7, oscKeySyncBit: 0 }));

    expect(low.feedback).toBe(0);
    expect(low.oscillatorSync).toBe(true);
    expect(high.feedback).toBe(7);
    expect(high.oscillatorSync).toBe(false);
  });

  it('desempaqueta sync, forma de onda y sensibilidad del LFO compartidos en el byte 116', () => {
    const patch = unpackVoice(
      buildVoiceData({
        ...BASE_VOICE,
        lfoKeySyncBit: 1,
        lfoWaveIndex: 5,
        lfoPitchModSensRaw: 7
      })
    );

    expect(patch.lfo.sync).toBe(true);
    expect(patch.lfo.wave).toBe('sample-hold');
    expect(patch.lfo.pitchModSens).toBe(7);
  });

  it('recorre las 6 formas de onda del LFO en su orden real', () => {
    const waves = ['triangle', 'saw-down', 'saw-up', 'square', 'sine', 'sample-hold'];
    for (const [index, wave] of waves.entries()) {
      const patch = unpackVoice(buildVoiceData({ ...BASE_VOICE, lfoWaveIndex: index }));
      expect(patch.lfo.wave).toBe(wave);
    }
  });

  it('convierte transpose 0-48 a semitonos restando 24 (centro sin transposición)', () => {
    const low = unpackVoice(buildVoiceData({ ...BASE_VOICE, transposeRaw: 0 }));
    const high = unpackVoice(buildVoiceData({ ...BASE_VOICE, transposeRaw: 48 }));

    expect(low.transpose).toBe(-24);
    expect(high.transpose).toBe(24);
  });

  it('convierte algorithm 0-31 a 1-32', () => {
    const low = unpackVoice(buildVoiceData({ ...BASE_VOICE, algorithmRaw: 0 }));
    const high = unpackVoice(buildVoiceData({ ...BASE_VOICE, algorithmRaw: 31 }));

    expect(low.algorithm).toBe(1);
    expect(high.algorithm).toBe(32);
  });

  it('rechaza una forma de onda de LFO fuera de rango', () => {
    expect(() =>
      unpackVoice(buildVoiceData({ ...BASE_VOICE, lfoWaveIndex: 6 }))
    ).toThrow(/forma de onda/);
  });

  it('recorta el nombre a la derecha, preservando el resto', () => {
    const patch = unpackVoice(buildVoiceData({ ...BASE_VOICE, name: 'LEAD 1   ' }));
    expect(patch.name).toBe('LEAD 1');
  });

  it('marca todos los operadores como habilitados: el banco no trae ese estado', () => {
    const patch = unpackVoice(buildVoiceData(BASE_VOICE));
    expect(patch.operators.every((operator) => operator.enabled)).toBe(true);
  });

  it('produce siempre patches con version 1', () => {
    const patch = unpackVoice(buildVoiceData(BASE_VOICE));
    expect(patch.version).toBe(PATCH_VERSION);
  });
});
