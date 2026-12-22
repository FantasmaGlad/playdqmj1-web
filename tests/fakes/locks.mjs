export class FakeLocks {
  denied = false;
  waiting = new Map();

  request(name, work) {
    if (this.denied) return Promise.reject(new DOMException("no locks for this page", "SecurityError"));
    const granted = (this.waiting.get(name) ?? Promise.resolve()).then(() => work({ name }));
    this.waiting.set(name, granted.catch(() => {}));
    return granted;
  }
}
