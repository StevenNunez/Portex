import { describe, expect, it } from "vitest";
import {
  atrasoMinutos,
  formatoDuracion,
  minutosTrabajados,
  pickShiftForEntry,
  pickShiftForExit,
  resumenPorPersona,
  salidaAnticipadaMinutos,
  shiftBounds,
  type AttendanceRow,
  type ShiftLite,
} from "@/lib/asistencia";

const turno = (over: Partial<ShiftLite> = {}): ShiftLite => ({
  id: "t1",
  date: "2026-11-26",
  type: "dia",
  start_time: "08:00:00",
  end_time: "16:00:00",
  location: null,
  ...over,
});

const en = (iso: string) => new Date(iso).getTime();

describe("turnos", () => {
  it("un turno de día empieza y termina el mismo día, en hora de Chile", () => {
    const { start, end } = shiftBounds(turno());
    expect(new Date(start).toISOString()).toBe("2026-11-26T11:00:00.000Z");
    expect(new Date(end).toISOString()).toBe("2026-11-26T19:00:00.000Z");
  });

  it("un turno de noche termina al día siguiente", () => {
    const { start, end } = shiftBounds(turno({ start_time: "22:00:00", end_time: "06:00:00" }));
    expect(end - start).toBe(8 * 3_600_000);
    expect(new Date(end).toISOString()).toBe("2026-11-27T09:00:00.000Z");
  });

  it("un turno de invierno usa el desfase de invierno", () => {
    const { start } = shiftBounds(turno({ date: "2026-07-15" }));
    expect(new Date(start).toISOString()).toBe("2026-07-15T12:00:00.000Z");
  });

  it("la tolerancia de 5 minutos no cuenta como atraso", () => {
    const t = turno();
    expect(atrasoMinutos(t, en("2026-11-26T11:05:00Z"))).toBe(0);
    expect(atrasoMinutos(t, en("2026-11-26T11:12:00Z"))).toBe(12);
    expect(atrasoMinutos(t, en("2026-11-26T10:50:00Z"))).toBe(0); // llegó antes
  });

  it("salida anticipada, también con tolerancia", () => {
    const t = turno();
    expect(salidaAnticipadaMinutos(t, en("2026-11-26T18:57:00Z"))).toBe(0);
    expect(salidaAnticipadaMinutos(t, en("2026-11-26T18:30:00Z"))).toBe(30);
  });

  it("asocia el marcaje al turno más cercano dentro de la ventana", () => {
    const dia = turno({ id: "dia" });
    const noche = turno({ id: "noche", start_time: "20:00:00", end_time: "08:00:00" });
    expect(pickShiftForEntry([dia, noche], en("2026-11-26T11:10:00Z"))?.id).toBe("dia");
    expect(pickShiftForEntry([dia, noche], en("2026-11-26T22:55:00Z"))?.id).toBe("noche");
    // A 7 horas de cualquier turno no se asocia a ninguno.
    expect(pickShiftForEntry([dia], en("2026-11-26T18:00:00Z"))).toBeNull();
  });

  it("la salida del turno de noche de ayer se asocia a ese turno", () => {
    const ayer = turno({ id: "ayer", date: "2026-11-25", start_time: "22:00:00", end_time: "06:00:00" });
    const hoy = turno({ id: "hoy" });
    expect(pickShiftForExit([ayer, hoy], en("2026-11-26T09:05:00Z"))?.id).toBe("ayer");
  });
});

const jornada = (over: Partial<AttendanceRow>): AttendanceRow => ({
  id: "a",
  staff_id: "s1",
  date: "2026-11-26",
  checked_in_at: "2026-11-26T11:00:00Z",
  checked_out_at: "2026-11-26T19:15:00Z",
  shift_id: null,
  late_minutes: null,
  early_leave_minutes: null,
  source: "tablet",
  closed_source: null,
  note: null,
  staff: { id: "s1", name: "Rosa Muñoz", role: "conserje", rut: null },
  ...over,
});

describe("resumen de asistencia", () => {
  it("minutos trabajados solo en jornadas cerradas", () => {
    expect(minutosTrabajados(jornada({}))).toBe(495);
    expect(minutosTrabajados(jornada({ checked_out_at: null }))).toBeNull();
  });

  it("agrupa por persona, cuenta atrasos y separa las jornadas abiertas", () => {
    const filas = [
      jornada({ id: "1", late_minutes: 12 }),
      jornada({ id: "2", checked_out_at: null }),
      jornada({
        id: "3",
        staff_id: "s2",
        checked_out_at: "2026-11-26T13:00:00Z",
        staff: { id: "s2", name: "Juan Pérez", role: "aseo", rut: null },
      }),
    ];
    const [rosa, juan] = resumenPorPersona(filas);
    expect(rosa).toMatchObject({ staffId: "s1", jornadas: 1, minutos: 495, abiertas: 1, atrasos: 1, minutosAtraso: 12 });
    expect(juan).toMatchObject({ staffId: "s2", jornadas: 1, minutos: 120, abiertas: 0, atrasos: 0 });
  });

  it("formatea duraciones como se leen", () => {
    expect(formatoDuracion(495)).toBe("8h 15m");
    expect(formatoDuracion(480)).toBe("8h");
    expect(formatoDuracion(45)).toBe("45m");
  });
});
