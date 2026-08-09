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
  advanceEnvelope,
  createEnvelopeState,
  ENVELOPE_STAGES,
  isEnvelopeFinished,
  MAX_RATE,
  rateForStepsPerSecond,
  rateStepsPerSecond,
  releaseEnvelope,
  RELEASE_STAGE,
  startEnvelope,
  SUSTAIN_STAGE,
  type EnvelopeState
} from './envelope';
export {
  computeEnvelopeCurve,
  rateForStageDuration,
  SUSTAIN_HOLD_SECONDS,
  type EnvelopeBreakpoint,
  type EnvelopeCurve,
  type EnvelopeCurvePoint
} from './envelope-curve';
export { feedbackModulationIndex } from './feedback';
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
  pitchEnvelopeFactor,
  PITCH_ENVELOPE_CENTER_SCALED,
  PITCH_ENVELOPE_MAX_CENTS,
  ratioFor
} from './frequency';
export {
  DB_PER_STEP,
  gainToOutputLevel,
  gainToScaledLevel,
  MAX_OUTPUT_LEVEL,
  MAX_SCALED_LEVEL,
  outputLevelToGain,
  scaledLevelToGain,
  scaleOutputLevel
} from './level';
export {
  advanceLfo,
  createLfoState,
  lfoAmplitudeGain,
  lfoDelaySeconds,
  lfoFrequencyHz,
  lfoPitchRatio,
  MAX_AMPLITUDE_MOD_SENS,
  MAX_LFO_DELAY,
  MAX_LFO_DEPTH,
  MAX_LFO_SPEED,
  MAX_PITCH_MOD_SENS,
  startLfo,
  tuneLfoRate,
  type LfoState
} from './lfo';
export {
  advanceOperator,
  createOperatorState,
  Q32_PER_RADIAN,
  resetOperatorPhase,
  setOperatorFrequency,
  type OperatorState
} from './operator';
export {
  envelopeRateScalingBonus,
  keyLevelScalingSteps,
  operatorGain,
  velocityLevelSteps
} from './scaling';
export { createSineTable, readWavetable, SINE_TABLE, TABLE_BITS, TABLE_SIZE } from './wavetable';
