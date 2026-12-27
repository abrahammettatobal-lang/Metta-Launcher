import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { translator, type Dictionary, type Translate } from "./translate";

export const LANGUAGES = [
  { id: "es", name: "Español", game: "es_es" },
  { id: "en", name: "English", game: "en_us" },
  { id: "pt", name: "Português", game: "pt_br" },
  { id: "fr", name: "Français", game: "fr_fr" },
  { id: "de", name: "Deutsch", game: "de_de" },
  { id: "it", name: "Italiano", game: "it_it" },
  { id: "pl", name: "Polski", game: "pl_pl" },
  { id: "tr", name: "Türkçe", game: "tr_tr" },
  { id: "ru", name: "Русский", game: "ru_ru" },
  { id: "ja", name: "日本語", game: "ja_jp" },
  { id: "zh", name: "简体中文", game: "zh_cn" },
] as const;

export type Language = (typeof LANGUAGES)[number]["id"];
/** `auto`: el idioma del sistema. */
export type LanguageChoice = Language | "auto";

const STORE = "metta.language";
const FILES = import.meta.glob<{ default: Dictionary }>("./locales/*.json");

const known = (id: string): id is Language => LANGUAGES.some((l) => l.id === id);

/** El primer idioma del sistema que tenemos; si no hay ninguno, inglés. */
export function pickLanguage(wanted: readonly string[]): Language {
  for (const full of wanted) {
    const id = full.toLowerCase().split(/[-_]/)[0]!;
    if (known(id)) return id;
    if (["ca", "gl", "eu"].includes(id)) return "es";
  }
  return "en";
}

function savedChoice(): LanguageChoice {
  try {
    const saved = localStorage.getItem(STORE);
    return saved && known(saved) ? saved : "auto";
  } catch {
    return "auto";
  }
}

const system = (): Language => (typeof window === "undefined" ? "es" : pickLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]));

const same: Translate = (text) => text;

let choice: LanguageChoice = typeof window === "undefined" ? "es" : savedChoice();
let language: Language = "es";
let current: Translate = same;
const listeners = new Set<() => void>();

/** Traduce un texto escrito en español. Solo hace falta fuera de React: el JSX ya lo hace. */
export const t = (text: string): string => current(text);
/** Falso en español: no hay nada que traducir. */
export const translating = (): boolean => current !== same;
/** Idioma para fechas, números y orden alfabético. */
export const locale = (): string => (language === "zh" ? "zh-CN" : language === "pt" ? "pt-BR" : language);

async function load(next: Language) {
  const file = FILES[`./locales/${next}.json`];
  const made = next === "es" || !file ? same : translator((await file()).default);
  language = next;
  current = made;
  document.documentElement.lang = locale();
  await invoke("set_language", { lang: LANGUAGES.find((l) => l.id === next)!.game }).catch(() => undefined);
}

/** Antes del primer dibujo. Si el archivo no se puede leer, la app sale en español. */
export const startLanguage = () => load(choice === "auto" ? system() : choice).catch((e) => console.error("[Metta] Idioma:", e));

export async function setLanguage(next: LanguageChoice) {
  await load(next === "auto" ? system() : next);
  choice = next;
  try {
    if (next === "auto") localStorage.removeItem(STORE);
    else localStorage.setItem(STORE, next);
  } catch {
    // Sin almacenamiento vale hasta cerrar la app.
  }
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useLanguage = () => useSyncExternalStore(subscribe, () => language);
export const useLanguageChoice = () => useSyncExternalStore(subscribe, () => choice);

/** Solo para las pruebas. */
export function testDictionary(next: Language, dictionary: Dictionary | null) {
  language = next;
  current = dictionary ? translator(dictionary) : same;
}
