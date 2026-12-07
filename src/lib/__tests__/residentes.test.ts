import { describe, expect, it } from "vitest";
import type { ResidentRow } from "@/lib/db";
import {
  construirUnidad,
  correoDeResidente,
  formatoDeUnidad,
  invitables,
  normalizarUnidad,
  sinCorreo,
  unidadCanonica,
  unidadDelPadron,
} from "@/lib/residentes";

const residente = (over: Partial<ResidentRow>): ResidentRow => ({
  id: "r1",
  unit_code: "A-101",
  name: "Carla Mena",
  household: null,
  tags: [],
  rut: null,
  contact: null,
  status: "activo",
  invite_email: null,
  invited_at: null,
  tieneCuenta: false,
  ...over,
});

describe("correo del residente", () => {
  it("prefiere el de la invitación y solo usa contacto si es un correo", () => {
    expect(correoDeResidente(residente({ invite_email: " carla@mail.cl ", contact: "otro@mail.cl" }))).toBe("carla@mail.cl");
    expect(correoDeResidente(residente({ contact: "carla@mail.cl" }))).toBe("carla@mail.cl");
    expect(correoDeResidente(residente({ contact: "+56 9 1234 5678" }))).toBe("");
  });

  it("invita solo a quien no tiene cuenta y tiene correo", () => {
    const filas = [
      residente({ id: "1", contact: "a@mail.cl" }),
      residente({ id: "2", contact: "b@mail.cl", tieneCuenta: true }),
      residente({ id: "3", contact: "+56 9 1111 2222" }),
    ];
    expect(invitables(filas).map((r) => r.id)).toEqual(["1"]);
    expect(sinCorreo(filas).map((r) => r.id)).toEqual(["3"]);
  });
});

describe("códigos de unidad", () => {
  it("normaliza separadores, tildes y mayúsculas, pero no los ceros", () => {
    expect(normalizarUnidad("a · 0307")).toBe("A0307");
    expect(normalizarUnidad("Torre Ñuñoa-12")).toBe("TORRENUNOA12");
    expect(normalizarUnidad("010")).not.toBe(normalizarUnidad("10"));
  });

  it("encuentra la unidad del padrón tal como está guardada", () => {
    const padron = ["A · 0307", "B · 0101"];
    expect(unidadCanonica("a-0307", padron)).toBe("A · 0307");
    expect(unidadCanonica("a-307", padron)).toBeNull();
    expect(unidadCanonica("  ", padron)).toBeNull();
  });

  it("al ligar un estacionamiento perdona los ceros si no hay ambigüedad", () => {
    const padron = ["A · 0307", "B · 0802", "C · 010", "C · 10"];
    expect(unidadDelPadron("B · 802", padron)).toBe("B · 0802");
    expect(unidadDelPadron("b-0802", padron)).toBe("B · 0802");
    expect(unidadDelPadron("A 307", padron)).toBe("A · 0307");
    // "C 10" existe tal cual: se usa ese, no el 010.
    expect(unidadDelPadron("C-10", padron)).toBe("C · 10");
    // "C 0010" podría ser cualquiera de los dos: no se adivina.
    expect(unidadDelPadron("C 0010", padron)).toBeNull();
    expect(unidadDelPadron("Z 999", padron)).toBeNull();
  });

  it("lee el formato que ya usa el edificio", () => {
    expect(formatoDeUnidad(["A · 0307", "B · 0101"])).toEqual({ separador: " · ", digitos: 4, torres: ["A", "B"] });
    expect(formatoDeUnidad(["A-101", "B-1204"])).toEqual({ separador: "-", digitos: 0, torres: ["A", "B"] });
    expect(formatoDeUnidad(["1204", "305"]).separador).toBe("");
    expect(formatoDeUnidad([]).separador).toBe("-");
  });

  it("arma la unidad nueva con ese formato y la torre como está escrita", () => {
    const f = formatoDeUnidad(["Norte-0201", "Sur-0105"]);
    expect(construirUnidad("norte", "404", f)).toBe("Norte-0404");
    expect(construirUnidad("los aromos", "4B", f)).toBe("Los Aromos-4B");
    expect(construirUnidad("a", "12", formatoDeUnidad(["1204"]))).toBe("A-12");
    expect(construirUnidad("", "1204", f)).toBe("1204");
    expect(construirUnidad("A", " ", f)).toBe("");
  });
});
