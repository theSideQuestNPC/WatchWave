// Choose the more readable ink using the pixels directly behind the details.
export function shareCardTextColor(pixels: Uint8Array, width: number): "#111111" | "#ffffff" {
  let luminance = 0;
  let samples = 0;
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  for (let y = 548; y < 580; y += 4) {
    for (let x = 60; x < Math.min(width, 990); x += 4) {
      const offset = (y * width + x) * 4;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      if (red === undefined || green === undefined || blue === undefined) continue;
      // The temporary text marker must not darken our background measurement.
      if (red === 1 && green === 2 && blue === 3) continue;
      luminance += 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
      samples++;
    }
  }
  return samples && luminance / samples > 0.179 ? "#111111" : "#ffffff";
}