import { Shot } from "./Shot";

const things = [
  { name: "Mundos nuevos", text: "Elige el mar, la roca, un solo bioma o el terreno capa a capa." },
  { name: "Recetas y botín", text: "Inventa recetas y decide qué sueltan criaturas, bloques y cofres." },
  { name: "Objetos, comerciantes y criaturas", text: "A tu medida, listos para usar en tu mundo." },
  { name: "Logros", text: "Los tuyos, con su aviso y su premio." },
  { name: "Texturas, sonidos y textos", text: "Redibuja un bloque, cambia un sonido o el nombre de lo que quieras." },
  { name: "Cuadros y música", text: "Cuelga tus fotos y pon tus canciones en el juego." },
];

export function MakeSection() {
  return (
    <section id="crear" className="section">
      <div className="container-page grid items-center gap-12 lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-14">
        <div>
          <h2 className="h2 text-balance">Haz tuyo el mundo, sin mods.</h2>
          <p className="lead mt-5 text-pretty">
            Editores con botones y dibujos en lugar de archivos. Lo que creas se
            guarda en tu mundo y le vale a quien juegue contigo.
          </p>
          <ul className="mt-8">
            {things.map((t) => (
              <li key={t.name} className="border-t border-line py-3.5">
                <b className="text-[15px] font-semibold">{t.name}</b>
                <p className="muted mt-0.5">{t.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <Shot name="mundo" alt="Pantalla para crear un mundo nuevo con opciones que el juego no enseña." />
      </div>
    </section>
  );
}
