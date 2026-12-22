export class FakeLocks {
  denied = false;
  waiting = new Map();

  request(name, { signal }, work) {
    if (this.denied) return Promise.reject(new DOMException("no locks for this page", "SecurityError"));
    if (signal.aborted) return Promise.reject(signal.reason);
    const { promise: turn, resolve, reject } = Promise.withResolvers();
    signal.addEventListener("abort", () => reject(signal.reason));
    const before = this.waiting.get(name) ?? Promise.resolve();
    before.then(resolve);
    const done = turn.then(() => work({ name }));
    this.waiting.set(name, before.then(() => done.catch(() => {})));
    return done;
  }
}
