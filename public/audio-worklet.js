class DsAudioWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.port.onmessage = (event) => {
      if (event.data instanceof Float32Array && event.data.length > 0) {
        if (this.queue.length < 32) {
          this.queue.push(event.data);
        }
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length < 2) {
      return true;
    }
    const left = out[0];
    const right = out[1];
    let frame = 0;
    while (frame < left.length) {
      if (this.queue.length === 0) {
        left.fill(0, frame);
        right.fill(0, frame);
        this.port.postMessage({ type: "need", frames: left.length * 4 });
        return true;
      }
      const chunk = this.queue[0];
      const avail = (chunk.length - this.offset) >> 1;
      const take = Math.min(avail, left.length - frame);
      for (let i = 0; i < take; i += 1) {
        left[frame + i] = chunk[this.offset + i * 2];
        right[frame + i] = chunk[this.offset + i * 2 + 1];
      }
      frame += take;
      this.offset += take * 2;
      if (this.offset >= chunk.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    if (this.queue.length < 4) {
      this.port.postMessage({ type: "need", frames: left.length * 4 });
    }
    return true;
  }
}

registerProcessor("ds-audio-processor", DsAudioWorkletProcessor);
