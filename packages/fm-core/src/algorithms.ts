/**
 * Las 32 topologías de interconexión de operadores del DX7 — RF-11, RF-12.
 *
 * Cada topología es un dato, no una rutina: declara, para cada operador, quiénes
 * son sus moduladores y si es portador, más el índice del único operador que
 * admite realimentación. El orden en que hay que evaluar los operadores para que
 * cada modulador se calcule antes que a quien modula no se escribe a mano por
 * topología — se deriva de estos mismos datos por ordenación topológica
 * (`computeEvaluationOrder`), una sola vez al cargar el patch (AD-9).
 *
 * Los diagramas del editor (RF-25) y el layout compartido servidor/cliente
 * (RT-5) parten de esta misma definición.
 *
 * Índices de operador: 0..5 corresponden a OP1..OP6, igual que `Patch.operators`
 * (RF-30) — no hay una segunda numeración paralela.
 *
 * En los algoritmos 4 y 6 el operador con realimentación no coincide con el de
 * su par de conexionado idéntico (3 y 5): ahí sí importa, porque si no las 32
 * topologías dejan de ser 32 topologías distintas. Verificado cruzando dos
 * implementaciones independientes de referencia (dexed, hexter) — no es un
 * capricho de transcripción.
 */

import { OPERATOR_COUNT } from './patch';

/** Enrutamiento de un operador dentro de una topología. */
export interface OperatorRouting {
  /** Índices (0..5) de los operadores cuya salida modula a éste, sin duplicados. */
  readonly modulators: readonly number[];
  /** true si el operador aporta directamente a la salida de la voz. */
  readonly isCarrier: boolean;
}

export type OperatorRoutings = readonly [
  OperatorRouting,
  OperatorRouting,
  OperatorRouting,
  OperatorRouting,
  OperatorRouting,
  OperatorRouting
];

export interface Algorithm {
  readonly operators: OperatorRoutings;
  /** Índice (0..5) del único operador que admite realimentación en esta topología (RF-12). */
  readonly feedbackOperator: number;
}

function routing(modulators: readonly number[], isCarrier: boolean): OperatorRouting {
  return { modulators, isCarrier };
}

/**
 * Las 32 topologías, en el mismo orden y numeración (1..32) que el DX7 y que
 * `Patch.algorithm`. Cada operador se lista OP1..OP6 (índices 0..5).
 */
export const ALGORITHMS: readonly Algorithm[] = [
  // 1: OP2->OP1*, OP2, OP4->OP3*, OP5->OP4, OP6->OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([4], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 2: OP2->OP1*, OP2(fb), OP4->OP3*, OP5->OP4, OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([4], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 1
  },
  // 3: OP2->OP1*, OP3->OP2, OP3, OP5->OP4*, OP6->OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([2], false),
      routing([], false),
      routing([4], true),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 4: OP2->OP1*, OP3->OP2, OP3, OP5->OP4(fb)*, OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([2], false),
      routing([], false),
      routing([4], true),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 3
  },
  // 5: OP2->OP1*, OP2, OP4->OP3*, OP4, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([], false),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 6: OP2->OP1*, OP2, OP4->OP3*, OP4, OP6->OP5(fb)*, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([], false),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 4
  },
  // 7: OP2->OP1*, OP2, OP4+OP5->OP3*, OP4, OP6->OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3, 4], true),
      routing([], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 8: OP2->OP1*, OP2, OP4+OP5->OP3*, OP4(fb), OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3, 4], true),
      routing([], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 3
  },
  // 9: OP2->OP1*, OP2(fb), OP4+OP5->OP3*, OP4, OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3, 4], true),
      routing([], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 1
  },
  // 10: OP2->OP1*, OP3->OP2, OP3(fb), OP5+OP6->OP4*, OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([2], false),
      routing([], false),
      routing([4, 5], true),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 2
  },
  // 11: OP2->OP1*, OP3->OP2, OP3, OP5+OP6->OP4*, OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([2], false),
      routing([], false),
      routing([4, 5], true),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 12: OP2->OP1*, OP2(fb), OP4+OP5+OP6->OP3*, OP4, OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3, 4, 5], true),
      routing([], false),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 1
  },
  // 13: OP2->OP1*, OP2, OP4+OP5+OP6->OP3*, OP4, OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3, 4, 5], true),
      routing([], false),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 14: OP2->OP1*, OP2, OP4->OP3*, OP5+OP6->OP4, OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([4, 5], false),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 15: OP2->OP1*, OP2(fb), OP4->OP3*, OP5+OP6->OP4, OP5, OP6  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([4, 5], false),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 1
  },
  // 16: OP2+OP3+OP5->OP1*, OP2, OP4->OP3, OP4, OP6->OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([1, 2, 4], true),
      routing([], false),
      routing([3], false),
      routing([], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 17: OP2+OP3+OP5->OP1*, OP2(fb), OP4->OP3, OP4, OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1, 2, 4], true),
      routing([], false),
      routing([3], false),
      routing([], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 1
  },
  // 18: OP2+OP3+OP4->OP1*, OP2, OP3(fb), OP5->OP4, OP6->OP5, OP6  (*portador)
  {
    operators: [
      routing([1, 2, 3], true),
      routing([], false),
      routing([], false),
      routing([4], false),
      routing([5], false),
      routing([], false)
    ],
    feedbackOperator: 2
  },
  // 19: OP2->OP1*, OP3->OP2, OP3, OP6->OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([2], false),
      routing([], false),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 20: OP3->OP1*, OP3->OP2*, OP3(fb), OP5+OP6->OP4*, OP5, OP6  (*portador)
  {
    operators: [
      routing([2], true),
      routing([2], true),
      routing([], false),
      routing([4, 5], true),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 2
  },
  // 21: OP3->OP1*, OP3->OP2*, OP3(fb), OP6->OP4*, OP6->OP5*, OP6  (*portador)
  {
    operators: [
      routing([2], true),
      routing([2], true),
      routing([], false),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 2
  },
  // 22: OP2->OP1*, OP2, OP6->OP3*, OP6->OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([5], true),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 23: OP1*, OP3->OP2*, OP3, OP6->OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([2], true),
      routing([], false),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 24: OP1*, OP2*, OP6->OP3*, OP6->OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([5], true),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 25: OP1*, OP2*, OP3*, OP6->OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([], true),
      routing([5], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 26: OP1*, OP3->OP2*, OP3, OP5+OP6->OP4*, OP5, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([2], true),
      routing([], false),
      routing([4, 5], true),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 27: OP1*, OP3->OP2*, OP3(fb), OP5+OP6->OP4*, OP5, OP6  (*portador)
  {
    operators: [
      routing([], true),
      routing([2], true),
      routing([], false),
      routing([4, 5], true),
      routing([], false),
      routing([], false)
    ],
    feedbackOperator: 2
  },
  // 28: OP2->OP1*, OP2, OP4->OP3*, OP5->OP4, OP5(fb), OP6*  (*portador)
  {
    operators: [
      routing([1], true),
      routing([], false),
      routing([3], true),
      routing([4], false),
      routing([], false),
      routing([], true)
    ],
    feedbackOperator: 4
  },
  // 29: OP1*, OP2*, OP4->OP3*, OP4, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([3], true),
      routing([], false),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 30: OP1*, OP2*, OP4->OP3*, OP5->OP4, OP5(fb), OP6*  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([3], true),
      routing([4], false),
      routing([], false),
      routing([], true)
    ],
    feedbackOperator: 4
  },
  // 31: OP1*, OP2*, OP3*, OP4*, OP6->OP5*, OP6(fb)  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([], true),
      routing([], true),
      routing([5], true),
      routing([], false)
    ],
    feedbackOperator: 5
  },
  // 32: OP1*, OP2*, OP3*, OP4*, OP5*, OP6(fb)*  (*portador)
  {
    operators: [
      routing([], true),
      routing([], true),
      routing([], true),
      routing([], true),
      routing([], true),
      routing([], true)
    ],
    feedbackOperator: 5
  }
];

/**
 * Deriva el orden de evaluación de una topología por ordenación topológica
 * (Kahn) sobre el grafo modulador→modulado, y lo escribe en `out` (AD-9): el
 * llamador reserva el arreglo una sola vez al cargar el patch y lo reutiliza en
 * cada recálculo, en vez de que esta función reserve uno nuevo por llamada.
 *
 * La realimentación no participa del grafo: es un lazo de una muestra sobre el
 * propio operador (RF-13), no una dependencia dentro del mismo bloque, así que
 * nunca puede cerrar un ciclo en esta ordenación.
 */
export function computeEvaluationOrder(algorithm: Algorithm, out: Int8Array): void {
  const inDegree = new Int8Array(OPERATOR_COUNT);
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    inDegree[op] = algorithm.operators[op].modulators.length;
  }

  let writeIndex = 0;
  const ready: number[] = [];
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    if (inDegree[op] === 0) ready.push(op);
  }

  while (ready.length > 0) {
    const op = ready.shift() as number;
    out[writeIndex] = op;
    writeIndex += 1;

    for (let candidate = 0; candidate < OPERATOR_COUNT; candidate += 1) {
      if (!algorithm.operators[candidate].modulators.includes(op)) continue;
      inDegree[candidate] -= 1;
      if (inDegree[candidate] === 0) ready.push(candidate);
    }
  }
}
