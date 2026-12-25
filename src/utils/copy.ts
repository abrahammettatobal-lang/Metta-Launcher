import { tap, toastOk } from "./tap";

/** Copia al portapapeles y lo confirma. */
export const copyText = (text: string, done: string) =>
  tap("Copiar", async () => {
    await navigator.clipboard.writeText(text);
    toastOk(done);
  });
