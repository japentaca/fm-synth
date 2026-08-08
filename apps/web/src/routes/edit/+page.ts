// El editor no admite render de servidor (RT-4): depende de AudioContext /
// AudioWorklet, inexistentes en el proceso de Node del render de servidor.
export const ssr = false;
