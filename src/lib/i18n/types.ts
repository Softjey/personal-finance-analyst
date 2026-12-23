export type Lang = "uk" | "en";

/** Translation values may interpolate `{name}` placeholders (filled by `translate`). */
export type Dictionary = Record<string, string>;

export type Strings = Record<Lang, Dictionary>;
