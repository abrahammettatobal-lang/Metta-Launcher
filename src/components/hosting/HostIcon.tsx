import { useRef } from "react";
import { hostIcon, hostIconSet, type HostInfo } from "../../services/api/hosting";
import { useAsync } from "../../hooks/useAsync";
import { tap, toastOk } from "../../utils/tap";

const SIDE = 64;

/** Recorta al cuadrado del centro y lo deja en 64 × 64, que es lo único que acepta el juego. */
async function toIcon(file: File): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("Esa imagen no se puede leer. Prueba con un PNG o un JPG.");
  });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d")!;
  const side = Math.min(bmp.width, bmp.height);
  // Los dibujos pequeños de píxeles se amplían sin emborronar.
  g.imageSmoothingEnabled = side > SIDE;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  bmp.close();
  return canvas.toDataURL("image/png");
}

/** El dibujo que ven los jugadores junto al nombre en su lista de servidores. */
export function HostIcon({ host }: { host: HostInfo }) {
  const { data: icon, reload } = useAsync(() => hostIcon(host.id), [host.id]);
  const input = useRef<HTMLInputElement>(null);
  const set = (work: () => Promise<string | null>, done: string) =>
    tap("Cambiar el icono", async () => {
      await hostIconSet(host.id, await work());
      await reload();
      toastOk(done, host.state.phase === "off" ? undefined : "Se verá la próxima vez que lo enciendas.");
    });
  return (
    <li>
      <div className="flex min-w-0 items-center gap-4">
        {icon ? <img src={icon} alt="" width={48} height={48} className="rounded-md [image-rendering:pixelated]" /> : <span className="slot !h-12 !w-12" aria-hidden="true" />}
        <div>
          <b>Icono</b>
          <p>El que sale junto al nombre en la lista de servidores.</p>
        </div>
      </div>
      <div className="flex gap-2">
        {icon && (
          <button type="button" className="btn-ghost" onClick={() => void set(async () => null, "Icono quitado")}>
            Quitar
          </button>
        )}
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          Elegir imagen
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          aria-label="Imagen del icono"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void set(() => toIcon(file), "Icono cambiado");
          }}
        />
      </div>
    </li>
  );
}
