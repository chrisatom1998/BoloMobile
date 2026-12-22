// Taking consent away must stop connected features in the same event, before
// storage finishes or a mounted screen receives new React props.
const listeners = new Set<() => void>();
let suspension: symbol | null = null;

export function isAiProcessingSuspended() {
  return suspension !== null;
}

export function onAiProcessingSuspended(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function suspendAiProcessing() {
  const token = Symbol('ai-consent');
  suspension = token;
  listeners.forEach((listener) => {
    try { listener(); } catch { /* One failed teardown cannot prevent the rest. */ }
  });
  return () => {
    if (suspension === token) suspension = null;
  };
}
