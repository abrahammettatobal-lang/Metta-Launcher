import { Shot } from "./Shot";

const points = [
  {
    title: "Más de 80 ajustes listos",
    text: "Gravedad, salto, creepers, cultivos, hornos, clima… Cada uno dice para qué sirve y cuál es su valor normal.",
  },
  {
    title: "Conjuntos para empezar",
    text: "«Vivir en la Luna», «Granja rápida», «Combate clásico»… Se ponen y se quitan de un clic.",
  },
  {
    title: "Listas completas",
    text: "Los números de cada criatura, bloque, objeto, comida, herramienta y efecto de tu versión, para cambiarlos uno a uno.",
  },
  {
    title: "Siempre hay vuelta atrás",
    text: "Los cambios van sobre una copia. El juego original no se toca y puedes pausarlos o quitarlos cuando quieras.",
  },
];

export function LabSection() {
  return (
    <section id="laboratorio" className="section">
      <div className="container-page">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,440px)_1fr] lg:gap-16">
          <h2 className="h2 text-balance">Cambia el código de Minecraft sin programar.</h2>
          <p className="lead max-w-[56ch] text-pretty lg:pt-2">
            El Laboratorio convierte el código del juego en controles que se
            entienden. Mueves uno, pulsas Probar y Minecraft se abre con tu
            cambio. Funciona en instancias normales y de Fabric.
          </p>
        </div>
        <div className="mt-12 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
          <Shot name="laboratorio" alt="El Laboratorio de Metta Launcher, con conjuntos de cambios y controles para ajustar el juego." />
          <dl>
            {points.map((p) => (
              <div key={p.title} className="border-t border-line py-5 first:border-t-0 first:pt-0">
                <dt className="h3">{p.title}</dt>
                <dd className="muted mt-1.5 text-pretty">{p.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
