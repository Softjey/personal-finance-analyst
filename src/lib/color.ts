/**
 * Colour maths for text tinted with a category's own colour. Dots, bars and charts keep the
 * colour as it is; only letters need to be darker to be read.
 */

export const hexChannels = (hex: string): number[] => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? [...value].map((c) => c + c).join("") : value;
  return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16));
};

/** `#rrggbb` + alpha → rgba string (used for tinted chips and heat cells). */
export const withAlpha = (hex: string, alpha: number): string => `rgba(${hexChannels(hex).join(", ")}, ${alpha})`;

const luminance = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast between two opaque colours given as channels. */
export const contrast = (a: number[], b: number[]): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

export const CHIP_TINT = 0.12;
/** The darkest ground a chip sits on: a highlighted row. */
export const CHIP_GROUND = "#f2f4f7";

/** What a chip of this colour is actually painted with, as opaque channels. */
export const chipBackground = (hex: string): number[] => {
  const ground = hexChannels(CHIP_GROUND);
  return hexChannels(hex).map((channel, i) => channel * CHIP_TINT + ground[i] * (1 - CHIP_TINT));
};

/** The same hue, darkened only as far as needed to read at 4.5:1 on its own tint. */
export const chipText = (hex: string): string => {
  const background = chipBackground(hex);
  const rgb = hexChannels(hex);
  let scale = 1;
  let text = rgb;
  // Scaling all three channels keeps hue and saturation.
  while (scale > 0 && contrast(text, background) < 4.5) {
    scale -= 0.02;
    text = rgb.map((channel) => Math.round(channel * scale));
  }
  return `#${text.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
};

export const chipStyle = (hex: string) => ({ background: withAlpha(hex, CHIP_TINT), color: chipText(hex) });

