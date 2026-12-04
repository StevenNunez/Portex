import { describe, expect, it } from "vitest";
import { esAdmin, puedePorteria } from "@/lib/permisos";

describe("permisos por rol", () => {
  it.each([
    ["admin", true, true],
    ["conserje", true, false],
    ["residente", false, false],
    [null, false, false],
    ["", false, false],
    ["ADMIN", false, false],
  ])("%s → portería %s, admin %s", (rol, porteria, admin) => {
    expect(puedePorteria(rol)).toBe(porteria);
    expect(esAdmin(rol)).toBe(admin);
  });
});
