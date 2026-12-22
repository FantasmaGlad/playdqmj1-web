const pending = new Map();
let lastId = 1_000;

export const posted = [];

export async function loadWorker(storage, locks, tab = "first") {
  Object.defineProperty(globalThis, "navigator", { value: { storage, locks }, configurable: true });
  let deliver;
  globalThis.addEventListener = (_type, listener) => { deliver = listener; };
  globalThis.postMessage = (reply, transfer) => {
    posted.push({ reply, transfer });
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  };
  await import(`../../build/js/shell/rom-worker.js?${tab}`);
  const ask = (data) => new Promise((resolve) => {
    const request = { id: ++lastId, ...data };
    pending.set(request.id, resolve);
    deliver({ origin: "", data: request });
  });
  return Object.assign(ask, { deliver });
}
