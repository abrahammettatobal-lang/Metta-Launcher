import { useNavigate, useSearchParams } from "react-router-dom";
import { Tabs } from "../../ui/Tabs";

const ITEMS = [
  { value: "/textures", label: "Texturas" },
  { value: "/sounds", label: "Sonidos" },
  { value: "/texts", label: "Textos" },
] as const;

/** Las tres formas de cambiar el aspecto del juego; conserva la instancia elegida. */
export function PersonalizeTabs({ value }: { value: (typeof ITEMS)[number]["value"] }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const i = params.get("i");
  return <Tabs label="Qué quieres cambiar" items={[...ITEMS]} value={value} onChange={(to) => nav(to + (i ? `?i=${encodeURIComponent(i)}` : ""), { replace: true })} />;
}
