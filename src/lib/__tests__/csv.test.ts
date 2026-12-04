import { describe, expect, it } from "vitest";
import { buildCsv, csvWithBom, parseCsv, toText } from "@/lib/csv";

describe("csv", () => {
  it("lee lo que exporta Excel chileno: punto y coma, BOM y CRLF", () => {
    const texto = "﻿Unidad;Nombre\r\nA-101;Carla Mena\r\nA-102;Juan Pérez\r\n";
    expect(parseCsv(texto)).toEqual([
      ["Unidad", "Nombre"],
      ["A-101", "Carla Mena"],
      ["A-102", "Juan Pérez"],
    ]);
  });

  it("aguanta comas dentro de comillas y comillas escapadas", () => {
    const texto = 'unidad,nombre\nA-1,"Pérez, Juan"\nA-2,"El ""Flaco"""';
    expect(parseCsv(texto)).toEqual([
      ["unidad", "nombre"],
      ["A-1", "Pérez, Juan"],
      ["A-2", 'El "Flaco"'],
    ]);
  });

  it("lo que escribe se vuelve a leer igual", () => {
    const filas = [["Unidad", "Nota"], ["A-1", 'dice "hola"; chao']];
    expect(parseCsv(buildCsv(filas))).toEqual(filas);
    expect(csvWithBom(filas).charCodeAt(0)).toBe(0xfeff);
  });

  it("deja cualquier celda como texto", () => {
    expect(toText(null)).toBe("");
    expect(toText("  x ")).toBe("x");
    expect(toText(42)).toBe("42");
  });
});
