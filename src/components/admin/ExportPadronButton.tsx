"use client";

import { useState } from "react";
import type { ResidentRow } from "@/lib/db";
import { csvWithBom } from "@/lib/csv";
import { formatRut } from "@/lib/rut";
import { todayInChile } from "@/lib/fecha";

/**
 * Descarga el padrón completo en un CSV que Excel abre en columnas y con las
 * tildes bien (separador `;` y BOM, igual que la bitácora).
 *
 * Existe porque la landing promete "tus datos son tuyos": el administrador que
 * se quiere ir, o que solo quiere un respaldo, se lleva su padrón sin pedirlo.
 */
const HEADERS = ["Unidad", "Nombre titular", "Tipo", "RUT", "Contacto", "Correo de invitación", "Estado", "Cuenta en Portex"];

export default function ExportPadronButton({
  rows,
  buildingName,
}: {
  rows: ResidentRow[];
  buildingName?: string | null;
}) {
  const [done, setDone] = useState(false);
  const empty = rows.length === 0;

  function download() {
    if (empty) return;

    const ordenadas = [...rows].sort((a, b) =>
      a.unit_code.localeCompare(b.unit_code, "es", { numeric: true })
    );
    const filas = ordenadas.map((r) => [
      r.unit_code,
      r.name,
      r.tags.join(", "),
      r.rut ? formatRut(r.rut) : "",
      r.contact ?? "",
      r.invite_email ?? "",
      r.status,
      r.tieneCuenta ? "Sí" : "No",
    ]);

    const slug = (buildingName ?? "portex")
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const blob = new Blob([csvWithBom([HEADERS, ...filas])], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `padron-${slug}-${todayInChile()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setDone(true);
    setTimeout(() => setDone(false), 2500);
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={empty}
      title={empty ? "El padrón está vacío" : "Descarga el padrón en un archivo que abre Excel"}
      style={{
        background: "white",
        border: "1px solid var(--px-line)",
        borderRadius: 8,
        padding: "9px 14px",
        fontSize: 13,
        fontWeight: 500,
        fontFamily: "var(--font-inter-tight), Inter, system-ui, sans-serif",
        cursor: empty ? "not-allowed" : "pointer",
        color: empty ? "var(--px-mid)" : done ? "var(--px-ok)" : "var(--px-ink2)",
        opacity: empty ? 0.6 : 1,
        transition: "color 0.2s ease",
        whiteSpace: "nowrap",
      }}
    >
      {done ? "✓ Descargado" : "Exportar padrón"}
    </button>
  );
}
