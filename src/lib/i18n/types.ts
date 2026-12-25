export type Lang = "uk" | "en" | "pl";

/** Translation values may interpolate `{name}` placeholders (filled by `translate`). */
export type Dictionary = Record<string, string>;

/** A feature's Ukrainian and English strings. Its Polish ones live in `pl/<feature>.ts`. */
export type Strings = Record<"uk" | "en", Dictionary>;
