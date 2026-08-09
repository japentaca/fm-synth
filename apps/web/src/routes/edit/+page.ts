// El editor no admite render de servidor (RT-4): depende de AudioContext /
// AudioWorklet, inexistentes en el proceso de Node del render de servidor. `prerender` va
// explícito además de `ssr`: sin esto, un cambio futuro que active prerender por defecto en
// `svelte.config.js` prerenderizaría esta ruta igual (ssr:false sólo evita el HTML servido en
// request-time, no el build-time) y produciría una página vacía en el bundle estático.
export const ssr = false;
export const prerender = false;
