/** Comando `/give` con la sintaxis de cada versión. */
export interface GiveRequest {
  id: string;
  count: number;
  name: string;
  unbreakable: boolean;
  enchantments: { id: string; level: number }[];
}

const parts = (version: string) => version.split(/[^\d]+/).map(Number);
export function atLeast(version: string, min: string): boolean {
  const [a, b] = [parts(version), parts(min)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

const quoted = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
/** Texto JSON metido entre comillas simples de un comando. */
const nested = (s: string) => `'${quoted(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export function giveCommand(version: string, r: GiveRequest): string {
  const book = r.id === "minecraft:enchanted_book";
  const name = r.name.trim();
  const tail = r.count > 1 ? ` ${r.count}` : "";
  const tags: string[] = [];
  if (atLeast(version, "1.20.5")) {
    if (r.enchantments.length) tags.push(`${book ? "stored_enchantments" : "enchantments"}={${r.enchantments.map((e) => `${quoted(e.id)}:${e.level}`).join(",")}}`);
    if (name) tags.push(`custom_name=${atLeast(version, "1.21.5") ? quoted(name) : nested(name)}`);
    if (r.unbreakable) tags.push("unbreakable={}");
    return `/give @s ${r.id}${tags.length ? `[${tags.join(",")}]` : ""}${tail}`;
  }
  if (r.enchantments.length) tags.push(`${book ? "StoredEnchantments" : "Enchantments"}:[${r.enchantments.map((e) => `{id:${quoted(e.id)},lvl:${e.level}s}`).join(",")}]`);
  if (name) tags.push(`display:{Name:${nested(name)}}`);
  if (r.unbreakable) tags.push("Unbreakable:1b");
  return `/give @s ${r.id}${tags.length ? `{${tags.join(",")}}` : ""}${tail}`;
}
