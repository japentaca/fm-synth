import { describe, expect, it } from 'vitest';
import { ALGORITHMS, computeEvaluationOrder, type Algorithm } from '../src/algorithms';
import { OPERATOR_COUNT } from '../src/patch';

describe('ALGORITHMS', () => {
  it('declara las 32 topologías del DX7', () => {
    expect(ALGORITHMS).toHaveLength(32);
  });

  it.each(ALGORITHMS.map((algorithm, index) => [index + 1, algorithm] as const))(
    'algoritmo %i tiene exactamente un operador con realimentación',
    (_number, algorithm) => {
      expect(algorithm.feedbackOperator).toBeGreaterThanOrEqual(0);
      expect(algorithm.feedbackOperator).toBeLessThan(OPERATOR_COUNT);
    }
  );

  it.each(ALGORITHMS.map((algorithm, index) => [index + 1, algorithm] as const))(
    'algoritmo %i tiene al menos un operador portador',
    (_number, algorithm) => {
      expect(algorithm.operators.some((operator) => operator.isCarrier)).toBe(true);
    }
  );

  it.each(ALGORITHMS.map((algorithm, index) => [index + 1, algorithm] as const))(
    'algoritmo %i no modula un operador consigo mismo fuera del lazo de realimentación',
    (_number, algorithm) => {
      algorithm.operators.forEach((operator, opIndex) => {
        expect(operator.modulators).not.toContain(opIndex);
      });
    }
  );

  it('algoritmo 1 replica la voz de inicialización: OP1 portador modulado por OP2', () => {
    const algorithm1 = ALGORITHMS[0];

    expect(algorithm1.operators[0].isCarrier).toBe(true);
    expect(algorithm1.operators[0].modulators).toEqual([1]);
    expect(algorithm1.feedbackOperator).toBe(5);
  });

  it('algoritmo 32 tiene los 6 operadores como portadores en paralelo', () => {
    const algorithm32 = ALGORITHMS[31];

    expect(algorithm32.operators.every((operator) => operator.isCarrier)).toBe(true);
    expect(algorithm32.operators.every((operator) => operator.modulators.length === 0)).toBe(true);
  });

  it('las 32 topologías son distintas entre sí', () => {
    const signatures = ALGORITHMS.map((algorithm) =>
      JSON.stringify({
        feedbackOperator: algorithm.feedbackOperator,
        operators: algorithm.operators.map((operator) => ({
          modulators: operator.modulators,
          isCarrier: operator.isCarrier
        }))
      })
    );

    expect(new Set(signatures).size).toBe(signatures.length);
  });
});

describe('computeEvaluationOrder', () => {
  function assertRespectsDependencies(algorithm: Algorithm, order: Int8Array) {
    const position = new Map<number, number>();
    for (let i = 0; i < order.length; i += 1) {
      position.set(order[i], i);
    }

    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      for (const modulator of algorithm.operators[op].modulators) {
        expect(position.get(modulator)).toBeLessThan(position.get(op) as number);
      }
    }
  }

  it.each(ALGORITHMS.map((algorithm, index) => [index + 1, algorithm] as const))(
    'algoritmo %i: el orden derivado respeta moduladores antes que modulados',
    (_number, algorithm) => {
      const order = new Int8Array(OPERATOR_COUNT);
      computeEvaluationOrder(algorithm, order);

      expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
      assertRespectsDependencies(algorithm, order);
    }
  );

  it('escribe sobre el arreglo preasignado que recibe, sin devolver uno nuevo', () => {
    const out = new Int8Array(OPERATOR_COUNT).fill(-1);
    const returned = computeEvaluationOrder(ALGORITHMS[0], out);

    expect(returned).toBeUndefined();
    expect(out).not.toContain(-1);
    expect([...out].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('recalcula de forma determinista: dos llamadas sobre el mismo algoritmo producen el mismo orden', () => {
    const first = new Int8Array(OPERATOR_COUNT);
    const second = new Int8Array(OPERATOR_COUNT);
    computeEvaluationOrder(ALGORITHMS[15], first);
    computeEvaluationOrder(ALGORITHMS[15], second);

    expect([...first]).toEqual([...second]);
  });
});
