import { describe, expect, it } from "vitest";
import {
  daysAgoInChile,
  endOfTodayUtc,
  hourInChile,
  minutesFromTime,
  minutesOfDayInChile,
  startOfDayUtc,
  startOfTodayUtc,
  todayInChile,
} from "@/lib/fecha";

describe("fecha en Chile", () => {
  it("de noche en Chile, UTC ya es mañana pero 'hoy' sigue siendo hoy", () => {
    // 22:30 del 26-nov en Chile (UTC−3) = 01:30 del 27-nov en UTC.
    const noche = new Date("2026-11-27T01:30:00Z");
    expect(todayInChile(noche)).toBe("2026-11-26");
  });

  it("el día empieza a la medianoche de Chile, en verano y en invierno", () => {
    expect(startOfDayUtc("2026-11-26")).toBe("2026-11-26T03:00:00.000Z"); // UTC−3
    expect(startOfDayUtc("2026-07-15")).toBe("2026-07-15T04:00:00.000Z"); // UTC−4
  });

  it("el desfase es el de la fecha pedida, no el de hoy", () => {
    // Antes se usaba el desfase del momento en que corría el código: un
    // turno de julio revisado en noviembre quedaba corrido una hora.
    expect(startOfDayUtc("2026-07-15")).toBe("2026-07-15T04:00:00.000Z");
  });

  it("startOfTodayUtc coincide con el día de hoy en Chile", () => {
    const noche = new Date("2026-11-27T01:30:00Z");
    expect(startOfTodayUtc(noche)).toBe("2026-11-26T03:00:00.000Z");
  });

  it("lee horas y minutos en Chile", () => {
    expect(hourInChile("2026-11-26T12:15:00Z")).toBe(9);
    expect(minutesOfDayInChile("2026-11-26T12:15:00Z")).toBe(9 * 60 + 15);
    expect(minutesOfDayInChile(new Date("2026-07-15T12:00:00Z"))).toBe(8 * 60);
  });

  it("convierte horas de turno de Postgres", () => {
    expect(minutesFromTime("08:30:00")).toBe(510);
    expect(minutesFromTime("22:00")).toBe(1320);
    expect(minutesFromTime("06")).toBe(360);
  });

  it("cuenta días hacia atrás en Chile", () => {
    const ahora = new Date("2026-11-27T01:30:00Z");
    expect(daysAgoInChile(0, ahora)).toBe("2026-11-26");
    expect(daysAgoInChile(30, ahora)).toBe("2026-10-27");
  });

  it("un pase 'para hoy' vence a las 23:59 de Chile, no de UTC", () => {
    // 10:00 del 05-dic en Chile (UTC−3): vence 23:59:59.999 de Chile = 02:59 UTC del 06.
    expect(endOfTodayUtc(new Date("2026-12-05T13:00:00Z")).toISOString()).toBe("2026-12-06T02:59:59.999Z");
    // 22:30 del 05-dic en Chile = 01:30 del 06 en UTC: sigue siendo el día 05.
    expect(endOfTodayUtc(new Date("2026-12-06T01:30:00Z")).toISOString()).toBe("2026-12-06T02:59:59.999Z");
    // En invierno (UTC−4).
    expect(endOfTodayUtc(new Date("2026-07-15T15:00:00Z")).toISOString()).toBe("2026-07-16T03:59:59.999Z");
  });

  it("el último día del mes pasa bien al siguiente", () => {
    expect(endOfTodayUtc(new Date("2026-12-31T15:00:00Z")).toISOString()).toBe("2027-01-01T02:59:59.999Z");
  });
});
