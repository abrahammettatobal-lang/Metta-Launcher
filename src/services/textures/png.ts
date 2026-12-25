import type { Picture } from "./pixels";

/** Lee un PNG (u otra imagen) como píxeles. */
export async function decode(url: string): Promise<Picture> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const { ctx } = sheet(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, 0, 0);
  const { width, height, data } = ctx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);
  return { width, height, data };
}

function sheet(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No se pudo preparar la imagen.");
  return { canvas, ctx };
}

export function toCanvas(p: Picture): HTMLCanvasElement {
  const { canvas, ctx } = sheet(p.width, p.height);
  const image = ctx.createImageData(p.width, p.height);
  image.data.set(p.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export const encode = (p: Picture) => toCanvas(p).toDataURL("image/png");
