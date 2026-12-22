export class FakePort {
  listeners = { message: [], error: [], messageerror: [] };
  sent = [];
  terminated = false;

  constructor(answer = () => null) {
    this.answer = answer;
  }

  addEventListener(type, listener) {
    this.listeners[type].push(listener);
  }

  postMessage(message) {
    this.sent.push(message);
    const reply = this.answer(message);
    if (reply) queueMicrotask(() => this.emit("message", { data: reply }));
  }

  terminate() {
    this.terminated = true;
  }

  emit(type, event) {
    for (const listener of this.listeners[type]) listener(event);
  }

  crash(message) {
    this.emit("error", Object.assign(new Event("error"), { message }));
  }
}
