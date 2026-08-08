// El módulo del worklet extiende AudioWorkletNode a nivel de módulo: no existe
// en el proceso de Node del render de servidor (RT-4). Esta ruta es sólo el
// arnés de Playwright, nunca necesita SSR.
export const ssr = false;
