// Debug / prototype switch. True only under `vite` (dev) or a QA build (`npm run build:qa` = VITE_QA=1). In a production build
// the constant folds to false, so the debug overlay (F3), window.__rr, ?debug&lvl=N / ?test=N and the prototype test levels are
// tree-shaken out of the bundle.
export const DEBUG = import.meta.env.DEV || import.meta.env.VITE_QA === '1'
export const debugRequested = () => DEBUG && typeof window !== 'undefined' && /[?&]debug(=1)?(&|$)/.test(window.location.search)
export const debugParam = name => {
  if (!debugRequested()) return 0
  const m = new RegExp('[?&]' + name + '=(\\d+)').exec(window.location.search)
  return m ? Number(m[1]) : 0
}
