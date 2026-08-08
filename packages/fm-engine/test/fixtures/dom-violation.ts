/**
 * Fixture deliberadamente inválido. No forma parte del motor y no lo compila
 * `tsconfig.json`: sólo `tsconfig.isolation.json` lo incluye, para que
 * `test/isolation.test.ts` compruebe que el typecheck de fm-engine falla ante
 * una referencia al DOM (RNF-6, §7.6).
 *
 * Si algún día esto compila, la configuración dejó entrar la lib "dom" y el
 * aislamiento del motor está roto.
 */
export const titleLength = document.title.length;
