import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import { encode, QR_ENCOMIENDA, QR_PREFIJO, toSvgPath } from "@/lib/qr";

/** Dibuja la matriz como imagen RGBA con margen y la lee con jsQR. */
function leer(matriz: boolean[][]): string | null {
  const escala = 4;
  const margen = 4;
  const lado = (matriz.length + margen * 2) * escala;
  const pixeles = new Uint8ClampedArray(lado * lado * 4).fill(255);
  for (let y = 0; y < matriz.length; y++) {
    for (let x = 0; x < matriz.length; x++) {
      if (!matriz[y][x]) continue;
      for (let dy = 0; dy < escala; dy++) {
        for (let dx = 0; dx < escala; dx++) {
          const px = (x + margen) * escala + dx;
          const py = (y + margen) * escala + dy;
          const i = (py * lado + px) * 4;
          pixeles[i] = pixeles[i + 1] = pixeles[i + 2] = 0;
        }
      }
    }
  }
  return jsQR(pixeles, lado, lado)?.data ?? null;
}

describe("qr", () => {
  const casos = [
    "hola",
    QR_PREFIJO + "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    QR_ENCOMIENDA + "0f9e8d7c6b5a49382716051423324150",
    "https://portex.cl/invitacion?token=" + "x".repeat(40),
    "y".repeat(106),
  ];

  it.each(casos)("un lector real lee lo mismo que se escribió (%#)", (texto) => {
    expect(leer(encode(texto))).toBe(texto);
  });

  it("elige la versión más chica que alcanza", () => {
    expect(encode("hola").length).toBe(21); // versión 1
    expect(encode("y".repeat(106)).length).toBe(41); // versión 6
  });

  it("avisa en vez de generar un QR malo si el texto no cabe", () => {
    expect(() => encode("z".repeat(107))).toThrow(/no cabe/);
  });

  it("el SVG trae un rectángulo por módulo oscuro", () => {
    const m = encode("hola");
    const oscuros = m.flat().filter(Boolean).length;
    expect(toSvgPath(m).match(/M/g)?.length).toBe(oscuros);
  });
});
