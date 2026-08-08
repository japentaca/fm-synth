export {
  createEngine,
  DEFAULT_BLOCK_SIZE,
  DEFAULT_POLYPHONY,
  type Engine,
  type EngineMetrics,
  type EngineOptions
} from './engine';
export { renderBlocks } from './harness';

export {
  A4_FREQUENCY,
  A4_MIDI_NOTE,
  CENTS_PER_OCTAVE,
  detuneFactor,
  DETUNE_CENTS_PER_STEP,
  fixedFrequency,
  frequencyToIncrement,
  MAX_TRANSPOSE,
  noteToFrequency,
  operatorFrequency,
  ratioFor
} from './frequency';
export {
  DB_PER_STEP,
  MAX_OUTPUT_LEVEL,
  MAX_SCALED_LEVEL,
  outputLevelToGain,
  scaleOutputLevel
} from './level';
export {
  advanceOperator,
  createOperatorState,
  resetOperatorPhase,
  setOperatorFrequency,
  type OperatorState
} from './operator';
export { createSineTable, readWavetable, SINE_TABLE, TABLE_BITS, TABLE_SIZE } from './wavetable';
