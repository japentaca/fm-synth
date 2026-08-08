import { OPERATOR_COUNT } from '@fm/core';

/**
 * Tiempo de asentamiento del suavizado de ganancia (AD-18). El primer paso
 * de un filtro de un polo es, en el peor caso — muestra al tope de la
 * escala, cambio de ganancia de punta a punta —, del mismo tamaño que el
 * coeficiente del filtro: para que ese paso nunca supere el umbral de 0.1
 * entre muestras consecutivas que RF-24 exige (idéntico al que §7.4 fija
 * para las envolventes), el coeficiente por bloque tiene que quedar bien
 * por debajo de 0.1. Con el cuanto de 128 muestras a 48kHz, 30ms de
 * constante de tiempo da un coeficiente ≈0.085 — margen real, no al límite.
 */
const DEFAULT_TIME_CONSTANT_SECONDS = 0.03;

/**
 * Debajo de esta distancia a destino, el filtro salta el resto del camino en
 * vez de seguir aproximándose de forma asintótica. Un `current += delta *
 * coefficient` nunca llega a igualar `target` bit a bit — para un cambio de
 * ganancia de punta a punta se estanca a una distancia no nula pero minúscula
 * después de unos cientos de bloques (residuo de punto flotante, no de
 * diseño), y sin este corte `settled` quedaría en `false` para siempre: cada
 * bloque futuro reafinaría voces y reservaría un patch nuevo sin necesidad,
 * exactamente lo que RNF-4 prohíbe. 1e-4 en ganancia lineal es inaudible por
 * varios órdenes de magnitud frente al umbral de 0.1 de RF-24.
 */
const SETTLE_EPSILON = 1e-4;

/**
 * Filtro de un polo a tasa de control: se pasa un paso por bloque, no por
 * muestra — los parámetros de patch son de tasa de control (RT-3), así que
 * no hace falta suavizar dentro del bloque, sólo evitar el escalón entre un
 * bloque y el siguiente.
 */
export class OnePoleSmoother {
  private current: number;
  private target: number;
  private readonly coefficient: number;

  constructor(initial: number, blockDurationSeconds: number, timeConstantSeconds = DEFAULT_TIME_CONSTANT_SECONDS) {
    this.current = initial;
    this.target = initial;
    this.coefficient = 1 - Math.exp(-blockDurationSeconds / timeConstantSeconds);
  }

  setTarget(value: number): void {
    this.target = value;
  }

  /** Avanza un bloque y devuelve el valor suavizado vigente. No reserva memoria. */
  step(): number {
    this.current += (this.target - this.current) * this.coefficient;
    if (Math.abs(this.target - this.current) <= SETTLE_EPSILON) {
      this.current = this.target;
    }
    return this.current;
  }

  get value(): number {
    return this.current;
  }

  get settled(): boolean {
    return this.current === this.target;
  }

  /** Salta directo al valor, sin rampa — para la carga inicial de un patch. */
  snapTo(value: number): void {
    this.current = value;
    this.target = value;
  }
}

/**
 * Un suavizador por operador, preasignado (RNF-4: nada se reserva en el
 * camino de audio una vez construida la instancia del worklet).
 */
export class GainSmootherBank {
  private readonly smoothers: OnePoleSmoother[];

  constructor(initialGains: readonly number[], blockDurationSeconds: number) {
    if (initialGains.length !== OPERATOR_COUNT) {
      throw new RangeError(`se esperaban ${OPERATOR_COUNT} ganancias iniciales, se recibieron ${initialGains.length}`);
    }
    this.smoothers = initialGains.map((gain) => new OnePoleSmoother(gain, blockDurationSeconds));
  }

  setTarget(operatorIndex: number, value: number): void {
    this.requireIndex(operatorIndex).setTarget(value);
  }

  snapTo(operatorIndex: number, value: number): void {
    this.requireIndex(operatorIndex).snapTo(value);
  }

  /** true si algún operador todavía no llegó a su destino (antes de avanzar el bloque). */
  anyUnsettled(): boolean {
    return this.smoothers.some((smoother) => !smoother.settled);
  }

  /** Avanza todos los operadores un bloque. */
  stepAll(): void {
    for (const smoother of this.smoothers) {
      smoother.step();
    }
  }

  valueOf(operatorIndex: number): number {
    return this.requireIndex(operatorIndex).value;
  }

  private requireIndex(operatorIndex: number): OnePoleSmoother {
    const smoother = this.smoothers[operatorIndex];
    if (smoother === undefined) {
      throw new RangeError(`índice de operador fuera de rango: ${operatorIndex}`);
    }
    return smoother;
  }
}
