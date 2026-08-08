import { describe, expect, it } from 'vitest';
import { measureEngineCost } from './measure-cost';

describe('medición de coste del motor (RNF-5)', () => {
  it('nsPerBlock y nsPerVoicePerBlock son elapsedNs repartido entre bloques y voces', () => {
    const polyphony = 4;
    const measuredBlocks = 200;

    const sample = measureEngineCost({ polyphony, measuredBlocks, warmupBlocks: 16 });

    expect(sample.polyphony).toBe(polyphony);
    expect(sample.blocksMeasured).toBe(measuredBlocks);
    expect(sample.elapsedNs).toBeGreaterThan(0);
    expect(sample.nsPerBlock).toBeCloseTo(sample.elapsedNs / measuredBlocks, 6);
    expect(sample.nsPerVoicePerBlock).toBeCloseTo(sample.nsPerBlock / polyphony, 6);
  });

  it('rechaza polifonía no positiva antes de medir', () => {
    expect(() => measureEngineCost({ polyphony: 0 })).toThrow(RangeError);
  });
});
