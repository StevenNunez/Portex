import type { CSSProperties } from "react";

/**
 * Los estilos de formulario de Portex, en un solo lugar.
 *
 * Hay dos tamaños porque hay dos maneras de usar la app: el panel del
 * administrador, con mouse y mucha información en pantalla (`CAMPO`), y la
 * portería y el portal del residente, con el dedo y apurados (`CAMPO_TACTIL`,
 * que además llega a 16 px para que iOS no haga zoom al tocarlo).
 *
 * Antes cada formulario copiaba su propia versión y se habían separado de a
 * poco: radios de 8, 10 y 12, letra de 13, 14, 15 y 16.
 */

const FUENTE = "var(--font-inter-tight), Inter, system-ui, sans-serif";

const BASE: CSSProperties = {
  width: "100%",
  fontFamily: FUENTE,
  border: "1px solid var(--px-line)",
  outline: "none",
  background: "white",
  color: "var(--px-ink)",
  letterSpacing: "-0.005em",
};

export const CAMPO: CSSProperties = {
  ...BASE,
  padding: "9px 12px",
  fontSize: 13,
  borderRadius: 8,
};

export const CAMPO_TACTIL: CSSProperties = {
  ...BASE,
  padding: "12px 14px",
  fontSize: 16,
  borderRadius: 10,
};

export const ETIQUETA: CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 500,
  marginBottom: 5,
  color: "var(--px-ink2)",
};

export const BOTON_PRIMARIO: CSSProperties = {
  width: "100%",
  padding: "10px",
  background: "var(--px-ink)",
  color: "var(--px-bone)",
  border: "none",
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
  fontFamily: FUENTE,
  letterSpacing: "-0.02em",
  cursor: "pointer",
};
