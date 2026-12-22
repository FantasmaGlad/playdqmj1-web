export async function loadWorker(storage) {
  Object.defineProperty(globalThis, "navigator", { value: { storage }, configurable: true });
  const pending = new Map();
  let deliver;
  globalThis.addEventListener = (_type, listener) => { deliver = listener; };
  globalThis.postMessage = (reply) => {
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  };
  await import("../../build/js/shell/rom-worker.js");
  return (data) => new Promise((resolve) => {
    pending.set(data.id, resolve);
    deliver({ origin: "", data });
  });
}
