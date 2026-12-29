import { en, type Dictionary } from "./en";
import { si } from "./si";

export type Lang = "si" | "en";
export type { Dictionary };
export const LANG_COOKIE = "lang";

/** Sinhala is the default. */
export function dictionaryFor(value: string | undefined): { lang: Lang; t: Dictionary } {
  return value === "en" ? { lang: "en", t: en } : { lang: "si", t: si };
}
