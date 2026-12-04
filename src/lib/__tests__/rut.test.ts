import { describe, expect, it } from "vitest";
import { formatRut, formatRutInput, isValidRut, normalizeRut } from "@/lib/rut";

describe("rut", () => {
  it("normaliza cualquier forma de escribirlo a la misma llave", () => {
    expect(normalizeRut("12.345.678-5")).toBe("123456785");
    expect(normalizeRut("12345678-5")).toBe("123456785");
    expect(normalizeRut(" 9.876.543-k ")).toBe("9876543K");
  });

  it("formatea con puntos y guion", () => {
    expect(formatRut("123456785")).toBe("12.345.678-5");
    expect(formatRut("9876543K")).toBe("9.876.543-K");
    expect(formatRut("1")).toBe("1");
  });

  it("acepta dígitos verificadores correctos, incluidos 0 y K", () => {
    expect(isValidRut("12.345.678-5")).toBe(true);
    expect(isValidRut("11.111.111-1")).toBe(true);
    expect(isValidRut("6.000.000-0")).toBe(false);
    expect(isValidRut("10.000.013-K")).toBe(true);
    expect(isValidRut("6-0")).toBe(false); // muy corto
  });

  it("rechaza tipeos en el dígito verificador y RUT con letras en el cuerpo", () => {
    expect(isValidRut("12.345.678-4")).toBe(false);
    expect(isValidRut("12.34K.678-5")).toBe(false);
    expect(isValidRut("")).toBe(false);
  });

  it("formatea mientras se escribe", () => {
    expect(formatRutInput("1")).toBe("1");
    expect(formatRutInput("12345")).toBe("1.234-5");
    expect(formatRutInput("12.345.6785")).toBe("12.345.678-5");
  });
});
