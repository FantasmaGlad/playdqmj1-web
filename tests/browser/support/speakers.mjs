export function tapSpeakers(page) {
  return page.addInitScript(() => {
    const { connect } = AudioNode.prototype;
    AudioNode.prototype.connect = function (target, ...ports) {
      if (target instanceof AudioDestinationNode) {
        window.synth = this;
        const splitter = target.context.createChannelSplitter(2);
        connect.call(this, splitter);
        window.speakers = ["left", "right"].map((_side, output) => {
          const speaker = target.context.createAnalyser();
          connect.call(splitter, speaker, output);
          return speaker;
        });
      }
      return connect.call(this, target, ...ports);
    };
  });
}

export function outputLevel(page) {
  return page.evaluate(() => {
    if (!window.speakers) return 0;
    const levels = window.speakers.map((speaker) => {
      const samples = new Float32Array(speaker.fftSize);
      speaker.getFloatTimeDomainData(samples);
      return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    });
    return Math.min(...levels);
  });
}
