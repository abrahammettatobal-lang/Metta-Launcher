/** Laboratorio: lectura y cambios del código de Minecraft. */
import { invoke } from "@tauri-apps/api/core";

/** Los `long` viajan como texto: JavaScript no representa todos sus valores. */
export type CodeValue =
  | { type: "int" | "float" | "double"; value: number }
  | { type: "long" | "string"; value: string };

export type CodeChange =
  | { kind: "constant"; index: number; original: CodeValue; value: CodeValue }
  | { kind: "result"; value: CodeValue | null };

export interface CodeEdit {
  /** Ajuste del que procede, o `manual`. */
  source: string;
  class: string;
  method: string;
  signature: string;
  /** Nombre para enseñarlo, si viene de una lista: «Piedra: dureza». */
  label?: string;
  change: CodeChange;
}

export type TweakValue = number | boolean | string;

export interface Recipe {
  enabled: boolean;
  version: string;
  tweaks: Record<string, TweakValue>;
  edits: CodeEdit[];
}

export interface CodeTarget {
  class: string;
  method: string;
  signature?: string;
  find?: CodeValue;
  nth?: number;
}

export interface CodeFound {
  /** Clase en la que está de verdad: cambian de carpeta entre versiones. */
  class: string;
  signature: string;
  index: number | null;
}

export interface ClassHit {
  name: string;
  methods: string[];
}

export interface MethodSummary {
  name: string;
  signature: string;
  returns: string;
  constants: number;
  hasCode: boolean;
}

export interface ClassView {
  name: string;
  parent: string | null;
  fields: string[];
  methods: MethodSummary[];
}

export interface CodeLine {
  label: string | null;
  tokens: { text: string; constant: number | null }[];
}

export interface MethodView {
  lines: CodeLine[];
  constants: CodeValue[];
  truncated: boolean;
}

export const codeOpen = (version: string) => invoke<void>("code_open", { version });
export const codeSearch = (version: string, query: string) => invoke<ClassHit[]>("code_search", { version, query });
export const codeClass = (version: string, name: string) => invoke<ClassView>("code_class", { version, class: name });
export const codeMethod = (version: string, name: string, method: string, signature: string) =>
  invoke<MethodView>("code_method", { version, class: name, method, signature });
export const codeProbe = (version: string, targets: CodeTarget[]) =>
  invoke<(CodeFound | null)[]>("code_probe", { version, targets });
/** Un número de una lista completa del juego. */
export interface Dial {
  entry: string;
  id: string | null;
  role: string;
  about: string | null;
  switch: boolean;
  class: string;
  method: string;
  signature: string;
  index: number;
  value: CodeValue;
}

export const codeCatalogue = (version: string, section: string) => invoke<Dial[]>("code_catalogue", { version, section });
export const recipeRead = (instancePath: string) => invoke<Recipe>("code_recipe", { instancePath });
export const recipeSave = (instancePath: string, recipe: Recipe) =>
  invoke<void>("code_recipe_save", { instancePath, recipe });
export const codePrepare = (instancePath: string, version: string, loader: string, jar: string) =>
  invoke<{ path: string; changes: number } | null>("code_prepare", { instancePath, version, loader, jar });
