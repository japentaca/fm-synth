/**
 * Función de Bessel de primera especie, orden `n`, por la serie de potencias
 * de recurrencia por cociente entre términos consecutivos. Evita calcular
 * factoriales grandes directamente —`(n+m)!` desborda mucho antes de que la
 * serie converja— y con 40 términos converge muy por debajo de la precisión
 * de punto flotante para los argumentos que usa la verificación de RNF-1
 * (`x` entre 0.5 y 5, `n` hasta 6).
 */
export function besselJ(n: number, x: number): number {
  const halfX = x / 2;

  let factorialN = 1;
  for (let i = 2; i <= n; i += 1) factorialN *= i;

  let term = halfX ** n / factorialN;
  let sum = term;

  for (let m = 1; m <= 40; m += 1) {
    term *= -(halfX * halfX) / (m * (n + m));
    sum += term;
  }

  return sum;
}
