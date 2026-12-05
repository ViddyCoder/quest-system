// LLM features need the API routes served by the Vite dev server (see vite.config.js).
// They are on under `npm run dev` and off in a static build such as GitHub Pages.
// Set VITE_LLM_ENABLED=true or false to override.
const flag = import.meta.env.VITE_LLM_ENABLED;

export const LLM_ENABLED = flag ? flag === "true" : import.meta.env.DEV;
