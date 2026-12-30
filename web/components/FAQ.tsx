"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconChevronDown } from "./Icons";

interface QA {
  q: string;
  a: React.ReactNode;
}

const faqs: QA[] = [
  {
    q: "¿Es gratis?",
    a: (
      <>
        Sí. Metta Launcher es <strong className="text-ink">100% gratuito</strong>{" "}
        y open source. No hay suscripciones, no hay anuncios, no hay
        microtransacciones, y no se requiere registro para usarlo.
      </>
    ),
  },
  {
    q: "¿El Laboratorio puede estropear mi juego?",
    a: (
      <>
        No. Los cambios se hacen sobre una copia, y el Minecraft original se
        queda como está. Tus mundos sí guardan lo que pase en ellos, así que haz
        una copia antes de probar algo bestia. Funciona en instancias normales y
        de Fabric, y está pensado para tus partidas: en servidores de otros,
        algunos cambios no hacen nada y otros pueden costarte una expulsión.
      </>
    ),
  },
  {
    q: "¿En qué idiomas está?",
    a: (
      <>
        En once, y sale en el de tu sistema. El español y el inglés están
        cuidados a mano; el resto son traducciones automáticas con las pantallas
        principales repasadas.
      </>
    ),
  },
  {
    q: "¿Funciona con Fabric?",
    a: (
      <>
        Sí. Al crear una instancia puedes elegir Fabric como loader y el
        launcher resolverá la versión del loader compatible con la versión de
        Minecraft que selecciones.
      </>
    ),
  },
  {
    q: "¿Funciona con Forge y NeoForge?",
    a: (
      <>
        Sí, ambos. Para NeoForge el launcher te enseña las
        versiones de tu Minecraft: primero las estables y, si todavía no hay
        ninguna, las betas.
      </>
    ),
  },
  {
    q: "¿Tiene Bedrock?",
    a: (
      <>
        Sí, pero <strong className="text-ink">sólo en Windows</strong> y sólo si
        ya tienes Minecraft Bedrock instalado desde Microsoft Store o Xbox App.
        Metta lo detecta automáticamente, lo lanza, te muestra la versión y te
        da accesos rápidos a tus mundos, resource packs y behavior packs. No
        sustituye a la copia oficial.
      </>
    ),
  },
  {
    q: "¿Puedo jugar en servidores sin cuenta Microsoft?",
    a: (
      <>
        Sí, en servidores que no verifican la cuenta (
        <code className="font-mono text-ink">online-mode=false</code>) y en
        partidas LAN: escribe la dirección junto a Jugar y el juego entra
        directo. Hypixel y los servidores Premium comprueban la compra con
        Mojang, así que ahí necesitas iniciar sesión con Microsoft.
      </>
    ),
  },
  {
    q: "¿Puedo usar mi skin con cuenta offline?",
    a: (
      <>
        Sí. Sube tu PNG o copia la skin de un jugador y guárdala en tu perfil
        offline: el launcher la instala sola en cada instancia al jugar. Tú la
        ves siempre; los demás jugadores la ven si el servidor usa un plugin de
        skins.
      </>
    ),
  },
  {
    q: "¿Por qué Windows dice que no es seguro?",
    a: (
      <>
        Porque Metta Launcher todavía no tiene un certificado de Code Signing
        comercial. Windows SmartScreen muestra ese aviso a las apps con poca
        reputación de descarga acumulada. No significa que el archivo esté
        infectado: el ejecutable se baja directamente del repositorio oficial.
        En la sección de instalación tienes los pasos exactos para continuar de
        forma segura.
      </>
    ),
  },
  {
    q: "¿Por qué macOS bloquea la app?",
    a: (
      <>
        Porque la notarización por parte de Apple requiere una cuenta de
        desarrollador de pago. Mientras eso llega, macOS marca la app como
        “de origen no identificado”. Puedes autorizarla solo a ella (sin
        desactivar Gatekeeper) desde Configuración del Sistema → Privacidad y
        seguridad.
      </>
    ),
  },
  {
    q: "¿Necesito Java?",
    a: (
      <>
        Para Minecraft Java sí. Metta detecta tus instalaciones de Java
        y, si falta la que pide tu versión, la descarga. También puedes elegir
        una concreta en Ajustes. Para Bedrock no se usa Java.
      </>
    ),
  },
  {
    q: "¿Dónde se guardan mis instancias?",
    a: (
      <>
        Por defecto en{" "}
        <code className="font-mono text-ink">
          %AppData%/MettaLauncher
        </code>{" "}
        en Windows y en el equivalente en macOS/Linux. Puedes cambiar el
        directorio raíz desde Ajustes; el launcher migrará la configuración sin
        moverte los mundos.
      </>
    ),
  },
];

export function FAQ() {
  return (
    <section id="faq" className="section">
      <div className="container-page">
        <div className="max-w-2xl">
          <h2 className="h2 text-balance">
            Lo que la gente suele preguntar antes de descargar.
          </h2>
        </div>

        <div className="mt-10 max-w-3xl border-t border-line">
          {faqs.map((f, i) => (
            <FAQItem key={f.q} item={f} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}

function FAQItem({ item, index }: { item: QA; index: number }) {
  const [open, setOpen] = useState(false);
  const id = `faq-${index}`;
  return (
    <div className="overflow-hidden border-b border-line">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full items-center justify-between gap-4 px-1 py-5 text-left"
      >
        <span className="text-[14.5px] font-semibold text-ink">
          {item.q}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted"
        >
          <IconChevronDown width={14} height={14} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="max-w-[68ch] px-1 pb-6 text-[14px] leading-relaxed text-ink-muted">
              {item.a}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
