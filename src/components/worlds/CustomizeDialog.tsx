import type { ComponentType, SVGProps } from "react";
import { Link } from "react-router-dom";
import { artLink } from "../../services/art/art";
import { goalsLink } from "../../services/goals/goals";
import { makingLink } from "../../services/making/making";
import { perksLink } from "../../services/perks/perks";
import { lootLink, recipesLink } from "../../services/recipes/own";
import { terrainLink } from "../../services/terrain/terrain";
import { Modal } from "../../ui/dialogs/Modal";
import { IconCubes, IconFlag, IconImage, IconMap, IconSparkle, IconTrophy, IconWand } from "../../ui/icons";

interface Option {
  title: string;
  what: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  to: (p: { world: string; name: string; version: string; instance: string }) => string;
}

const OPTIONS: Option[] = [
  { title: "Comodidades", what: "Volver a casa, imán, coordenadas, ver a oscuras…", icon: IconSparkle, to: ({ world, name, version }) => perksLink({ world, name, version }) },
  { title: "Terreno", what: "Minerales, estructuras, biomas y tus construcciones por el mundo.", icon: IconMap, to: terrainLink },
  { title: "Cuadros y música", what: "Tus fotos en la pared y tus canciones en el tocadiscos.", icon: IconImage, to: ({ world, name, version }) => artLink({ world, name, version }) },
  { title: "Creaciones", what: "Objetos, comerciantes y criaturas inventados por ti.", icon: IconWand, to: ({ world, name, version }) => makingLink({ world, name, version }) },
  { title: "Retos propios", what: "Tus logros, con premios.", icon: IconFlag, to: ({ world, name, version }) => goalsLink({ world, name, version }) },
  { title: "Recetas propias", what: "Cómo se fabrica cada cosa.", icon: IconCubes, to: ({ world, name, version }) => recipesLink({ world, name, version }) },
  { title: "Botín", what: "Qué hay en los cofres y qué sueltan las criaturas.", icon: IconTrophy, to: ({ world, name, version }) => lootLink({ world, name, version }) },
];

/** Todo lo que se puede cambiar de un mundo sin mods. */
export function CustomizeDialog({ onClose, ...world }: { world: string; name: string; version: string; instance: string; onClose: () => void }) {
  return (
    <Modal title={`Personalizar «${world.name}»`} description="Todo funciona con el Minecraft normal, sin instalar mods. Se puede quitar cuando quieras." size="lg" onClose={onClose}>
      <ul className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => (
          <li key={o.title}>
            <Link className="option-card h-full" to={o.to(world)}>
              <b>
                <o.icon width={15} height={15} className="mr-2 align-[-2px]" />
                {o.title}
              </b>
              <span>{o.what}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
