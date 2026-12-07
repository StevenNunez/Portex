"use client";

import { useState } from "react";
import { QR_ENCOMIENDA } from "@/lib/qr";
import QrCodigo, { codigoLegible } from "./QrCodigo";

/**
 * Lo que llegó para el departamento.
 *
 * Resuelve las dos preguntas que hoy se hacen bajando a portería: ¿llegó mi
 * paquete? y ¿puede retirarlo otra persona? El código se puede mandar por
 * WhatsApp a quien vaya a buscarlo —la nana, el hijo, un vecino— y en la
 * portería queda escrito quién se lo llevó.
 *
 * Y la tercera, que faltaba: ¿ya lo retiraron? Cada encomienda dice su
 * estado con todas sus letras. En Inicio se ven las que esperan y las que se
 * retiraron en las últimas 24 horas; en Mi depto, el historial completo.
 */

export interface EncomiendaMia {
  id: string;
  courier: string | null;
  description: string | null;
  code: string;
  token: string;
  status: "pendiente" | "retirada";
  receivedAt: string;
  pickedUpAt: string | null;
  pickedUpBy: string | null;
  pickupMethod: "codigo" | "qr" | "manual" | null;
  /** Se retiró en las últimas 24 horas (lo calcula el servidor). */
  retiradaReciente?: boolean;
}

const CARD: React.CSSProperties = {
  background: "white",
  border: "1px solid var(--px-line)",
  borderRadius: 18,
  padding: "18px 18px 20px",
};

const MONO: React.CSSProperties = {
  fontFamily: "var(--font-jetbrains-mono)",
  fontSize: 11,
  letterSpacing: "0.08em",
  color: "var(--px-mid)",
};

function cuando(iso: string) {
  const d = new Date(iso);
  const hoy = new Date();
  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1);
  const dia = (x: Date) => x.toLocaleDateString("es-CL", { timeZone: "America/Santiago" });
  const hora = d.toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false });
  if (dia(d) === dia(hoy)) return `hoy ${hora}`;
  if (dia(d) === dia(ayer)) return `ayer ${hora}`;
  return `${d.toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short" })} ${hora}`;
}

const COMO_SE_RETIRO: Record<"codigo" | "qr" | "manual", string> = {
  qr: "con QR",
  codigo: "con código",
  manual: "sin código",
};

/** La etiqueta de estado: lo primero que el ojo busca en cada fila. */
export function EstadoEncomienda({ status }: { status: EncomiendaMia["status"] }) {
  const retirada = status === "retirada";
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        flexShrink: 0,
        padding: "4px 9px",
        borderRadius: 999,
        fontFamily: "var(--font-jetbrains-mono)",
        fontSize: 10.5,
        fontWeight: 600,
        letterSpacing: "0.08em",
        background: retirada ? "oklch(0.95 0.05 150)" : "oklch(0.95 0.06 75)",
        color: retirada ? "var(--px-ok)" : "oklch(0.5 0.12 60)",
      }}
    >
      {retirada ? (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 6.2 5 8.6 9.5 3.6" />
        </svg>
      ) : (
        <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: "currentColor" }} />
      )}
      {retirada ? "RETIRADA" : "EN PORTERÍA"}
    </span>
  );
}

/** Una encomienda que ya salió de portería: quién, cuándo y cómo. */
function FilaRetirada({ e, primera }: { e: EncomiendaMia; primera: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 0",
        borderTop: primera ? "none" : "1px solid var(--px-line2)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 500, color: "var(--px-ink)" }}>
          {e.courier ?? "Encomienda"}
        </div>
        <div style={{ fontSize: 13, color: "var(--px-ink2)", marginTop: 2, lineHeight: 1.45 }}>
          {e.pickedUpBy ? `La retiró ${e.pickedUpBy}` : "Retirada"}
          {e.pickedUpAt ? ` · ${cuando(e.pickedUpAt)}` : ""}
        </div>
        <div style={{ ...MONO, marginTop: 3 }}>
          LLEGÓ {cuando(e.receivedAt).toUpperCase()}
          {e.pickupMethod ? ` · ${COMO_SE_RETIRO[e.pickupMethod].toUpperCase()}` : ""}
        </div>
      </div>
      <EstadoEncomienda status="retirada" />
    </div>
  );
}

export default function MisEncomiendas({
  encomiendas,
  unitCode,
  modo = "inicio",
  onVerHistorial,
}: {
  encomiendas: EncomiendaMia[];
  unitCode: string;
  /**
   * `inicio`: lo que espera y lo retirado en las últimas 24 horas.
   * `historial`: todo, para la pestaña Mi depto.
   */
  modo?: "inicio" | "historial";
  onVerHistorial?: () => void;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);

  const pendientes = encomiendas.filter((e) => e.status === "pendiente");
  const todasRetiradas = encomiendas.filter((e) => e.status === "retirada");
  const retiradas =
    modo === "inicio" ? todasRetiradas.filter((e) => e.retiradaReciente) : todasRetiradas;
  const masAntiguas = todasRetiradas.length - retiradas.length;

  if (modo === "inicio" && pendientes.length === 0 && retiradas.length === 0) return null;

  return (
    <section style={CARD}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-0.02em" }}>
          {modo === "historial" ? "Encomiendas" : "Lo que llegó para ti"}
        </div>
        {pendientes.length > 0 && (
          <span style={{ ...MONO, color: "oklch(0.5 0.12 60)" }}>
            {pendientes.length} EN PORTERÍA
          </span>
        )}
      </div>
      <div style={{ fontSize: 13, color: "var(--px-mid)", marginTop: 2, marginBottom: 14 }}>
        {pendientes.length === 0
          ? encomiendas.length === 0
            ? "Cuando llegue algo a tu nombre, aparece acá y te avisamos."
            : "No tienes nada esperando en portería."
          : pendientes.length === 1
          ? "Te espera 1 encomienda. Muestra el código en conserjería."
          : `Te esperan ${pendientes.length} encomiendas. Muestra el código en conserjería.`}
      </div>

      {pendientes.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {pendientes.map((e) => {
            const abierto = abierta === e.id;
            const texto =
              `Encomienda de ${e.courier ?? "portería"} para el ${unitCode}.\n` +
              `Muestra este código en conserjería para retirarla: ${codigoLegible(e.code)}.`;

            return (
              <div
                key={e.id}
                style={{
                  padding: "13px 14px",
                  background: "var(--px-paper)",
                  border: "1px solid var(--px-line2)",
                  borderRadius: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 500 }}>{e.courier ?? "Encomienda"}</div>
                    <div style={{ ...MONO, marginTop: 2 }}>LLEGÓ {cuando(e.receivedAt).toUpperCase()}</div>
                  </div>
                  <EstadoEncomienda status="pendiente" />
                </div>

                {/* El código a la vista: es lo que se dicta en conserjería y
                    no debería costar un toque más llegar a él. */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12 }}>
                  <div>
                    <div style={{ ...MONO, fontSize: 10 }}>CÓDIGO DE RETIRO</div>
                    <div
                      style={{
                        fontFamily: "var(--font-jetbrains-mono)",
                        fontSize: 22,
                        fontWeight: 600,
                        letterSpacing: "0.06em",
                        marginTop: 2,
                      }}
                    >
                      {codigoLegible(e.code)}
                    </div>
                  </div>
                  <button
                    onClick={() => setAbierta((actual) => (actual === e.id ? null : e.id))}
                    aria-expanded={abierto}
                    style={{
                      flexShrink: 0,
                      background: abierto ? "var(--px-ink)" : "transparent",
                      color: abierto ? "var(--px-bone)" : "var(--px-ink)",
                      border: "1px solid var(--px-line)",
                      borderRadius: 10,
                      padding: "10px 14px",
                      font: "inherit",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    {abierto ? "Ocultar QR" : "QR o compartir"}
                  </button>
                </div>

                {abierto && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--px-line2)" }}>
                    <QrCodigo
                      contenido={QR_ENCOMIENDA + e.token}
                      code={e.code}
                      textoCompartir={texto}
                      etiquetaBoton="Mandárselo a quien la retira"
                      alt={`Código QR para retirar la encomienda de ${e.courier ?? "portería"}`}
                      pie="Muéstralo en conserjería. También puede retirarla otra persona: mándale el código y queda registrado a su nombre. Te avisamos apenas la retiren."
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {retiradas.length > 0 && (
        <div style={{ marginTop: pendientes.length ? 18 : 0 }}>
          <div style={{ ...MONO, marginBottom: 2 }}>
            {modo === "inicio" ? "RETIRADAS HOY Y AYER" : "YA RETIRADAS"}
          </div>
          <div>
            {retiradas.map((e, i) => (
              <FilaRetirada key={e.id} e={e} primera={i === 0} />
            ))}
          </div>
        </div>
      )}

      {modo === "inicio" && onVerHistorial && masAntiguas > 0 && (
        <button
          onClick={onVerHistorial}
          style={{
            marginTop: 12,
            width: "100%",
            background: "transparent",
            border: "1px solid var(--px-line)",
            borderRadius: 10,
            padding: "11px",
            font: "inherit",
            fontSize: 14,
            color: "var(--px-ink)",
            cursor: "pointer",
          }}
        >
          Ver historial de encomiendas
        </button>
      )}
    </section>
  );
}
