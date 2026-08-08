import { describe, expect, it } from 'vitest';
import { ALGORITHMS } from '../src/algorithms';
import { OPERATOR_COUNT } from '../src/patch';
import {
  computeAlgorithmScene,
  computeAllAlgorithmScenes,
  renderAlgorithmSceneToSvg,
  type AlgorithmScene
} from '../src/layout';

const NUMBERS = ALGORITHMS.map((_, index) => index + 1);

describe('computeAlgorithmScene', () => {
  it('rechaza números de algoritmo fuera de 1..32', () => {
    expect(() => computeAlgorithmScene(0)).toThrow(RangeError);
    expect(() => computeAlgorithmScene(33)).toThrow(RangeError);
    expect(() => computeAlgorithmScene(1.5)).toThrow(RangeError);
  });

  it.each(NUMBERS)('algoritmo %i: un nodo por operador, coherente con la definición de datos', (n) => {
    const algorithm = ALGORITHMS[n - 1];
    const scene = computeAlgorithmScene(n);

    expect(scene.algorithmNumber).toBe(n);
    expect(scene.feedbackOperator).toBe(algorithm.feedbackOperator);
    expect(scene.nodes).toHaveLength(OPERATOR_COUNT);

    const byOperator = new Map(scene.nodes.map((node) => [node.operator, node]));
    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      const node = byOperator.get(op);
      expect(node).toBeDefined();
      expect(node!.label).toBe(`OP${op + 1}`);
      expect(node!.isCarrier).toBe(algorithm.operators[op].isCarrier);
      expect(node!.isFeedback).toBe(op === algorithm.feedbackOperator);
      expect(Number.isFinite(node!.x)).toBe(true);
      expect(Number.isFinite(node!.y)).toBe(true);
    }
  });

  it.each(NUMBERS)('algoritmo %i: una arista de escena por cada entrada de modulators (RF-11)', (n) => {
    const algorithm = ALGORITHMS[n - 1];
    const scene = computeAlgorithmScene(n);

    const expectedEdges = algorithm.operators.reduce((sum, op) => sum + op.modulators.length, 0);
    expect(scene.edges).toHaveLength(expectedEdges);

    for (const edge of scene.edges) {
      expect(algorithm.operators[edge.to].modulators).toContain(edge.from);
    }
  });

  it.each(NUMBERS)('algoritmo %i: los portadores quedan en la fila más baja del diagrama (mayor y)', (n) => {
    const scene = computeAlgorithmScene(n);
    const maxY = Math.max(...scene.nodes.map((node) => node.y));
    for (const node of scene.nodes) {
      if (node.isCarrier) expect(node.y).toBe(maxY);
    }
  });

  it.each(NUMBERS)('algoritmo %i: ningún par de nodos comparte posición', (n) => {
    const scene = computeAlgorithmScene(n);
    const positions = new Set(scene.nodes.map((node) => `${node.x},${node.y}`));
    expect(positions.size).toBe(scene.nodes.length);
  });

  it.each(NUMBERS)('algoritmo %i: el ancho y el alto contienen a todos los nodos', (n) => {
    const scene = computeAlgorithmScene(n);
    for (const node of scene.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x).toBeLessThanOrEqual(scene.width);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeLessThanOrEqual(scene.height);
    }
  });

  it('es determinista: dos llamadas para el mismo algoritmo producen la misma escena', () => {
    expect(computeAlgorithmScene(7)).toEqual(computeAlgorithmScene(7));
  });

  it('algoritmo 32 (todos portadores) queda en una única fila, ordenado por índice de operador', () => {
    const scene = computeAlgorithmScene(32);
    const ys = new Set(scene.nodes.map((node) => node.y));
    expect(ys.size).toBe(1);

    const sortedByOperator = [...scene.nodes].sort((a, b) => a.operator - b.operator);
    for (let i = 1; i < sortedByOperator.length; i += 1) {
      expect(sortedByOperator[i].x).toBeGreaterThan(sortedByOperator[i - 1].x);
    }
  });
});

describe('computeAllAlgorithmScenes', () => {
  it('devuelve las 32 escenas en orden 1..32', () => {
    const scenes = computeAllAlgorithmScenes();
    expect(scenes.map((scene: AlgorithmScene) => scene.algorithmNumber)).toEqual(NUMBERS);
  });
});

describe('renderAlgorithmSceneToSvg', () => {
  it.each(NUMBERS)('algoritmo %i: SVG bien formado con una etiqueta por operador', (n) => {
    const scene = computeAlgorithmScene(n);
    const svg = renderAlgorithmSceneToSvg(scene);

    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).not.toContain('<undefined');
    expect(svg).not.toContain('NaN');

    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      expect(svg).toContain(`>OP${op + 1}<`);
    }

    expect((svg.match(/<line /g) ?? []).length).toBe(scene.edges.length);
    // Un único lazo de realimentación (RF-13): exactamente un operador lo admite por topología.
    expect((svg.match(/data-feedback-loop="true"/g) ?? []).length).toBe(1);
  });

  it.each(NUMBERS)('algoritmo %i: el lazo de realimentación no sale del viewBox sin importar la fila', (n) => {
    const scene = computeAlgorithmScene(n);
    const svg = renderAlgorithmSceneToSvg(scene);

    const match = svg.match(/<path d="([^"]*)"[^>]*data-feedback-loop="true"/);
    expect(match).not.toBeNull();

    const coordinates = (match![1].match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const yValues = coordinates.filter((_, index) => index % 2 === 1);
    for (const y of yValues) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(scene.height);
    }
  });

  it('es determinista: renderizar la misma escena dos veces produce la misma cadena', () => {
    const scene = computeAlgorithmScene(19);
    expect(renderAlgorithmSceneToSvg(scene)).toBe(renderAlgorithmSceneToSvg(scene));
  });

  it('no referencia el DOM ni objetos globales del navegador', () => {
    const scene = computeAlgorithmScene(1);
    const svg = renderAlgorithmSceneToSvg(scene);
    expect(typeof svg).toBe('string');
  });
});
