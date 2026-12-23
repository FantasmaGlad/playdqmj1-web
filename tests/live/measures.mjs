const SHARP_STEP = 16;

export function measurePicture(page, png) {
  return page.evaluate(async ([base64, sharpStep]) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))]));
    const { width, height } = picture;
    const context = new OffscreenCanvas(width, height).getContext("2d");
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    const lightAt = (pixel) => (data[pixel * 4] + data[pixel * 4 + 1] + data[pixel * 4 + 2]) / 3;
    let light = 0;
    let sharp = 0;
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      light += lightAt(pixel);
      if (pixel % width > 0 && Math.abs(lightAt(pixel) - lightAt(pixel - 1)) >= sharpStep) sharp += 1;
    }
    return { light: light / (width * height), sharp };
  }, [png.toString("base64"), SHARP_STEP]);
}

export function measureSound(page) {
  return page.evaluate(() => {
    const { audio_active_channels: channels } = window.playdqmj1.snapshot();
    if (!window.speakers) return { channels, time: 0, sides: [] };
    const sides = window.speakers.map((speaker) => {
      const samples = new Float32Array(speaker.fftSize);
      speaker.getFloatTimeDomainData(samples);
      const crossed = samples.filter((sample, index) => index > 0 && sample * samples[index - 1] < 0);
      return { level: samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0), crossings: crossed.length / samples.length };
    });
    return { channels, time: window.speakers[0].context.currentTime, sides };
  });
}
