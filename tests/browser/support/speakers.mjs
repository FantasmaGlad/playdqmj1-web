export function tapSpeakers(page) {
  return page.addInitScript(() => {
    const { connect } = AudioNode.prototype;
    AudioNode.prototype.connect = function (target, ...ports) {
      if (target instanceof AudioDestinationNode) {
        window.synth = this;
        window.speakers = target.context.createAnalyser();
        connect.call(this, window.speakers);
      }
      return connect.call(this, target, ...ports);
    };
  });
}

export function outputLevel(page) {
  return page.evaluate(() => {
    if (!window.speakers) return 0;
    const samples = new Float32Array(window.speakers.fftSize);
    window.speakers.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  });
}
