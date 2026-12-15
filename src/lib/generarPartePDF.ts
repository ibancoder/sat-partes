import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

type Cliente = {
  nombre?: string | null;
  nif?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  email?: string | null;
};

type Jornada = {
  fecha: string;
  horas: number;
  notas?: string | null;
};

type Material = {
  descripcion: string;
  cantidad: number;
  unidad?: string | null;
};

type PartePDF = {
  numero: string | number;
  cliente?: Cliente | null;
  direccion_intervencion?: string;
  tecnico?: string;
  descripcion?: string;
  estado?: string;
  fecha_creacion?: string;
  fecha_cierre?: string | null;
  jornadas: Jornada[];
  materiales: Material[];
  firmaTecnico?: string | null;
  firmaCliente?: string | null;
};

function fechaBonita(fecha?: string | null) {
  if (!fecha) return "";

  const fechaLimpia = fecha.slice(0, 10); // Eliminar la parte de la hora si está presente
  const partes = fechaLimpia.split("-");

  if (partes.length !== 3) return "";

  const [anio, mes, dia] = partes;
  return `${dia}/${mes}/${anio}`;
}
export function generarPartePDFDocumento(
  parte: PartePDF,
  opciones: { exigirFirmas?: boolean } = {},
) {
  if (opciones.exigirFirmas && (!parte.firmaTecnico || !parte.firmaCliente)) {
    throw new Error("El parte debe contener ambas firmas.");
  }
  const pdf = new jsPDF();
  const ancho = pdf.internal.pageSize.getWidth();
  const margen = 12;
  let y = 10;
  const limite = pdf.internal.pageSize.getHeight() - 20;
  function nuevaPagina() {
    pdf.addPage();
    y = 20;
  }
  function reservar(alto: number) {
    if (y + alto > limite) nuevaPagina();
  }

  // Colores corporativos
  const azul = [15, 53, 91] as [number, number, number];
  const azulClaro = [222, 233, 246] as [number, number, number];

  // Encabezado
  pdf.setTextColor(...azul);
  pdf.setDrawColor(67, 137, 206);
  pdf.setLineWidth(0.4);
  pdf.setFont("helvetica", "bolditalic");
  pdf.setFontSize(23);
  pdf.text("TELETECNICS S.L.", margen, y + 5, {
    renderingMode: "stroke",
  });
  pdf.setFontSize(10);
  pdf.setFont("helvetica", "italic");
  pdf.text("Tube Systems Since 1983", margen, y + 11);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(
    "C/ Àliga, 39 · 08290 Cerdanyola del Vallès (Barcelona)",
    110,
    y + 2,
  );
  pdf.text("Tel. 93 580 87 10 sat@teletecnics.com", 110, y + 7);
  //pdf.text("sat@teletecnics.com", 110, y + 12);

  y += 21;
  pdf.setDrawColor(0, 105, 175);
  pdf.setLineWidth(0.8);
  pdf.line(margen, y, ancho - margen, y);

  // Título
  y += 10;
  pdf.setFillColor(...azul);
  pdf.roundedRect(margen, y - 6, ancho - margen * 2, 15, 2, 2, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(17);
  pdf.text("PARTE DE TRABAJO", margen + 5, y + 4);
  pdf.setFontSize(12);
  pdf.text(`N.º ${parte.numero}`, ancho - margen - 5, y + 4, {
    align: "right",
  });

  y += 20;

  // Función para los títulos de sección
  function seccion(titulo: string, espacio = 5) {
    reservar(12 + espacio);
    pdf.setFillColor(...azul);
    pdf.roundedRect(margen, y, ancho - margen * 2, 8, 1.5, 1.5, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(titulo.toUpperCase(), margen + 4, y + 5.5);
    y += 12;
  }

  // Filas de uno o dos campos, con ajuste de texto independiente.
  type Campo = [string, string | number | null | undefined];
  function fila(izquierda: Campo, derecha?: Campo) {
    const inicio = margen + 3;
    const disponible = ancho - margen * 2 - 6;
    const separacion = 5;
    const anchoIzq = derecha ? (disponible - separacion) * 0.53 : disponible;
    const anchoDer = disponible - separacion - anchoIzq;
    pdf.setTextColor(30, 30, 30);
    pdf.setFontSize(9);

    function preparar([etiqueta, valor]: Campo, x: number, anchoCampo: number) {
      pdf.setFont("helvetica", "bold");
      const anchoEtiqueta = pdf.getTextWidth(etiqueta) + 2;
      pdf.setFont("helvetica", "normal");
      const lineas: string[] = pdf.splitTextToSize(
        String(valor ?? "—"),
        anchoCampo - anchoEtiqueta,
      );
      return { etiqueta, x, anchoEtiqueta, lineas };
    }
    const campos = [preparar(izquierda, inicio, anchoIzq)];
    if (derecha)
      campos.push(preparar(derecha, inicio + anchoIzq + separacion, anchoDer));
    const total = Math.max(1, ...campos.map((c) => c.lineas.length));
    for (let i = 0; i < total; i++) {
      reservar(5);
      for (const c of campos) {
        if (i === 0) {
          pdf.setFont("helvetica", "bold");
          pdf.text(c.etiqueta, c.x, y);
        }
        pdf.setFont("helvetica", "normal");
        if (c.lineas[i] !== undefined)
          pdf.text(c.lineas[i], c.x + c.anchoEtiqueta, y);
      }
      y += 5;
    }
  }

  // Datos del cliente
  seccion("Datos del cliente");
  fila(["Nombre:", parte.cliente?.nombre], ["NIF/CIF:", parte.cliente?.nif]);
  fila(["Dirección fiscal:", parte.cliente?.direccion]);
  fila(
    ["Teléfono:", parte.cliente?.telefono],
    ["Email actual:", parte.cliente?.email],
  );

  y += 3;

  // Datos de intervención
  seccion("Datos de la intervención");
  fila(["Dirección:", parte.direccion_intervencion]);
  fila(
    ["Técnico:", parte.tecnico],
    ["Fecha creación:", fechaBonita(parte.fecha_creacion)],
  );
  fila(["Estado:", parte.estado]);

  y += 3;

  // Trabajos realizados
  seccion("Trabajos realizados");
  pdf.setTextColor(30, 30, 30);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  const descripcion = pdf.splitTextToSize(
    parte.descripcion || "Sin descripción",
    ancho - margen * 2 - 6,
  );
  for (const linea of descripcion) {
    reservar(5);
    pdf.text(linea, margen + 3, y);
    y += 5;
  }
  y += 7;

  // Jornadas
  seccion("Jornadas de trabajo", 25);
  const totalHoras = parte.jornadas.reduce(
    (total, jornada) => total + Number(jornada.horas || 0),
    0,
  );

  autoTable(pdf, {
    startY: y,
    head: [["Fecha", "Horas", "Observaciones"]],
    body: parte.jornadas.map((j) => [
      fechaBonita(j.fecha),
      `${Number(j.horas).toFixed(2).replace(".", ",")} h`,
      j.notas || "",
    ]),
    showFoot: "lastPage",
    foot: [["", `${totalHoras.toFixed(2).replace(".", ",")} h`, "Total horas"]],
    theme: "grid",
    headStyles: { fillColor: azul },
    footStyles: { fillColor: azulClaro, textColor: [20, 30, 45] },
    styles: { fontSize: 7, cellPadding: 1.5 },
    margin: { top: 20, bottom: 20, left: margen, right: margen },
    showHead: "everyPage",
  });

  y = (pdf as any).lastAutoTable.finalY + 8;

  // Materiales
  seccion("Materiales utilizados", 25);
  autoTable(pdf, {
    startY: y,
    head: [["Descripción", "Cantidad", "Unidad"]],
    body: parte.materiales.map((m) => [
      m.descripcion,
      String(m.cantidad),
      m.unidad || "",
    ]),
    theme: "grid",
    headStyles: { fillColor: azul },
    styles: { fontSize: 7, cellPadding: 1.5 },
    margin: { top: 20, bottom: 20, left: margen, right: margen },
    showHead: "everyPage",
  });

  y = (pdf as any).lastAutoTable.finalY + 10;

  // Firmas: si no caben, pasan a una página nueva
  reservar(48);

  const anchoFirma = (ancho - margen * 2 - 10) / 2;

  function bloqueFirma(x: number, titulo: string, imagen?: string | null) {
    pdf.setFillColor(...azul);
    pdf.roundedRect(x, y, anchoFirma, 8, 1, 1, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text(titulo, x + 3, y + 5.5);

    pdf.setDrawColor(170, 185, 205);
    pdf.roundedRect(x, y + 8, anchoFirma, 25, 2, 2);

    if (imagen) {
      try {
        pdf.addImage(imagen, "PNG", x + 5, y + 10, anchoFirma - 10, 17);
      } catch {
        if (opciones.exigirFirmas) {
          throw new Error(`No se pudo insertar la imagen: ${titulo}.`);
        }
        // En borradores se conserva el espacio de firma.
      }
    }
  }

  bloqueFirma(margen, "FIRMA DEL TÉCNICO", parte.firmaTecnico);
  bloqueFirma(
    margen + anchoFirma + 10,
    "FIRMA DEL CLIENTE",
    parte.firmaCliente,
  );

  y += 43;
  pdf.setTextColor(30, 30, 30);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(
    `Fecha de cierre: ${fechaBonita(parte.fecha_cierre) || "—"}`,
    margen,
    y,
  );

  // Número de página
  const paginas = pdf.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    pdf.setPage(i);
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 120);
    pdf.text(
      `TELETECNICS S.L. · Parte ${parte.numero} · Página ${i}/${paginas}`,
      ancho / 2,
      289,
      { align: "center" },
    );
  }

  return pdf;
}

export function generarPartePDF(parte: PartePDF) {
  return generarPartePDFDocumento(parte).output("blob");
}

export function generarPartePDFArrayBuffer(
  parte: PartePDF,
  opciones: { exigirFirmas?: boolean } = {},
) {
  return generarPartePDFDocumento(parte, opciones).output("arraybuffer");
}
