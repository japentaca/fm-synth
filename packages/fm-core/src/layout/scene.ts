/**
 * Disposición de los diagramas de topología — RF-25, RT-5, AD-2.
 *
 * Deriva una escena de grafo (nodos con posición, aristas, etiquetas) a partir
 * de `ALGORITHMS` (`../algorithms`), la única definición de las 32 topologías.
 * No hay posiciones escritas a mano por topología: la fila de cada operador es
 * su distancia — por trayecto más largo — hasta un portador (fila 0 = los
 * portadores, en la base del diagrama), y la columna dentro de la fila surge
 * de un heurístico de baricentro sobre los operadores que ya modula (más
 * abajo en el grafo), el mismo tipo de heurístico que usa el trazado por
 * capas de grafos dirigidos (Sugiyama) para mantener las cadenas alineadas
 * verticalmente. Ni este módulo ni `svg.ts` referencian el DOM (RT-5): el
 * aislamiento de fm-core (RNF-6) lo verifica `scripts/check-isolation.ts`.
 */

import { OPERATOR_COUNT } from '../patch';
import { ALGORITHMS, type Algorithm } from '../algorithms';

const MARGIN = 32;
const COLUMN_SPACING = 72;
const ROW_SPACING = 72;

/** Radio de nodo compartido con `svg.ts` — vive acá porque el margen superior de la escena depende de él. */
export const NODE_RADIUS = 18;

/**
 * Cuánto se eleva sobre el centro del nodo el lazo de realimentación que
 * dibuja `svg.ts` (`feedbackLoopPath`). El operador realimentado puede caer
 * en cualquier fila según la topología (RF-12): si el margen superior de la
 * escena no reserva al menos esto, el lazo de la fila más alta se dibuja con
 * `y` negativo, fuera del `viewBox` que esta misma función calcula.
 */
export const FEEDBACK_LOOP_RISE = NODE_RADIUS * 2;

/** Margen superior: `MARGIN` de respiro más el espacio que puede ocupar el lazo de realimentación. */
const TOP_MARGIN = MARGIN + FEEDBACK_LOOP_RISE;

export interface SceneNode {
  /** Índice de operador 0..5, igual numeración que `Patch.operators` (RF-30). */
  readonly operator: number;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly isCarrier: boolean;
  readonly isFeedback: boolean;
}

export interface SceneEdge {
  /** Índice de operador del modulador. */
  readonly from: number;
  /** Índice de operador del operador modulado. */
  readonly to: number;
}

export interface AlgorithmScene {
  readonly algorithmNumber: number;
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly feedbackOperator: number;
}

/**
 * Distancia de cada operador al portador más lejano que alimenta, contando
 * por el trayecto más largo. Los portadores están a distancia 0. La
 * realimentación no participa (RF-13: es un lazo de una muestra sobre el
 * propio operador, no una arista del grafo de modulación), así que el grafo
 * modulador→modulado es siempre acíclico y la recursión siempre termina.
 */
function computeDepths(algorithm: Algorithm): number[] {
  const children: number[][] = Array.from({ length: OPERATOR_COUNT }, () => []);
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    for (const modulator of algorithm.operators[op].modulators) {
      children[modulator].push(op);
    }
  }

  const depth = new Array<number>(OPERATOR_COUNT).fill(-1);

  function depthOf(op: number): number {
    if (depth[op] !== -1) return depth[op];
    if (algorithm.operators[op].isCarrier) {
      depth[op] = 0;
      return 0;
    }
    const kids = children[op];
    // Un operador sin portador aguas abajo no ocurre en ninguna de las 32
    // topologías (todo camino termina en un portador); de darse, distancia 1
    // lo coloca justo sobre la fila de portadores en vez de romper el layout.
    if (kids.length === 0) {
      depth[op] = 1;
      return 1;
    }
    let max = 0;
    for (const child of kids) {
      const childDepth = 1 + depthOf(child);
      if (childDepth > max) max = childDepth;
    }
    depth[op] = max;
    return max;
  }

  for (let op = 0; op < OPERATOR_COUNT; op += 1) depthOf(op);
  return depth;
}

/** Asigna fila (0 = portadores) y columna a cada operador — ver comentario de cabecera. */
function layoutOperators(algorithm: Algorithm): { row: number[]; column: number[]; rowCount: number; maxColumns: number } {
  const depths = computeDepths(algorithm);

  const uniqueDepths = Array.from(new Set(depths)).sort((a, b) => a - b);
  const rowOfDepth = new Map(uniqueDepths.map((d, i) => [d, i]));
  const rowCount = uniqueDepths.length;

  const row = depths.map((d) => rowOfDepth.get(d) as number);
  const byRow: number[][] = Array.from({ length: rowCount }, () => []);
  for (let op = 0; op < OPERATOR_COUNT; op += 1) byRow[row[op]].push(op);

  const children: number[][] = Array.from({ length: OPERATOR_COUNT }, () => []);
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    for (const modulator of algorithm.operators[op].modulators) {
      children[modulator].push(op);
    }
  }

  const column = new Array<number>(OPERATOR_COUNT).fill(0);

  // Fila 0 (portadores): orden estable por índice de operador.
  byRow[0].sort((a, b) => a - b);
  byRow[0].forEach((op, index) => {
    column[op] = index;
  });

  // Filas siguientes: baricentro de las columnas ya asignadas a lo que cada
  // operador modula (siempre en filas ya resueltas, más abajo en el grafo).
  // Sin hijos (no debería darse, ver `computeDepths`), cae al orden por
  // índice de operador.
  for (let r = 1; r < rowCount; r += 1) {
    const withBarycenter = byRow[r].map((op) => {
      const kids = children[op];
      const barycenter = kids.length > 0 ? kids.reduce((sum, k) => sum + column[k], 0) / kids.length : op;
      return { op, barycenter };
    });
    withBarycenter.sort((a, b) => a.barycenter - b.barycenter || a.op - b.op);
    withBarycenter.forEach(({ op }, index) => {
      column[op] = index;
    });
  }

  const maxColumns = byRow.reduce((max, r) => Math.max(max, r.length), 0);
  return { row, column, rowCount, maxColumns };
}

/** Construye la escena de una de las 32 topologías (RF-25), 1..32 como `Patch.algorithm`. */
export function computeAlgorithmScene(algorithmNumber: number): AlgorithmScene {
  if (!Number.isInteger(algorithmNumber) || algorithmNumber < 1 || algorithmNumber > ALGORITHMS.length) {
    throw new RangeError(
      `computeAlgorithmScene: algorithmNumber debe ser un entero entre 1 y ${ALGORITHMS.length}, se recibió ${algorithmNumber}`
    );
  }

  const algorithm = ALGORITHMS[algorithmNumber - 1];
  const { row, column, rowCount, maxColumns } = layoutOperators(algorithm);

  const rowWidth: number[] = new Array(rowCount).fill(0);
  for (let op = 0; op < OPERATOR_COUNT; op += 1) rowWidth[row[op]] += 1;

  const nodes: SceneNode[] = [];
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    const r = row[op];
    // Centra cada fila más angosta que la más ancha del diagrama.
    const offset = ((maxColumns - rowWidth[r]) * COLUMN_SPACING) / 2;
    nodes.push({
      operator: op,
      label: `OP${op + 1}`,
      x: MARGIN + offset + column[op] * COLUMN_SPACING,
      y: TOP_MARGIN + (rowCount - 1 - r) * ROW_SPACING,
      isCarrier: algorithm.operators[op].isCarrier,
      isFeedback: op === algorithm.feedbackOperator
    });
  }

  const edges: SceneEdge[] = [];
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    for (const modulator of algorithm.operators[op].modulators) {
      edges.push({ from: modulator, to: op });
    }
  }

  return {
    algorithmNumber,
    width: MARGIN * 2 + Math.max(0, maxColumns - 1) * COLUMN_SPACING,
    height: TOP_MARGIN + MARGIN + Math.max(0, rowCount - 1) * ROW_SPACING,
    nodes,
    edges,
    feedbackOperator: algorithm.feedbackOperator
  };
}

/** Las 32 escenas, en el mismo orden 1..32 que `ALGORITHMS` — para el selector del editor (RF-25). */
export function computeAllAlgorithmScenes(): AlgorithmScene[] {
  const scenes: AlgorithmScene[] = [];
  for (let n = 1; n <= ALGORITHMS.length; n += 1) scenes.push(computeAlgorithmScene(n));
  return scenes;
}
