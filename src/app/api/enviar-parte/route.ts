import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { generarPartePDFArrayBuffer } from "@/lib/generarPartePDF";

//export const runtime = "nodejs";

function escaparHTML(valor: string) {
  return valor.replace(/[&<>"']/g, (caracter) => {
    const entidades: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entidades[caracter];
  });
}

export async function POST(request: Request) {
  try {
    const autorizacion = request.headers.get("Authorization");
    const token = autorizacion?.replace(/^Bearer\s+/i, "");

    if (!token) {
      return NextResponse.json(
        { error: "Debes iniciar sesión para enviar el correo." },
        { status: 401 },
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const smtpUser = process.env.SMTP_USER;
    const smtpPassword = process.env.SMTP_PASSWORD;
    const remitente = process.env.SMTP_FROM_EMAIL;

    const imapHost = process.env.IMAP_HOST;
    const imapPort = Number(process.env.IMAP_PORT || 993);
    const imapUser = process.env.IMAP_USER;
    const imapPassword = process.env.IMAP_PASSWORD;

    if (
      !supabaseUrl ||
      !supabaseKey ||
      !smtpHost ||
      !smtpUser ||
      !smtpPassword ||
      !remitente
    ) {
      throw new Error("Falta configurar alguna variable de entorno.");
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    const { data: usuarioDatos, error: errorUsuario } =
      await supabase.auth.getUser(token);

    if (errorUsuario || !usuarioDatos.user) {
      return NextResponse.json(
        { error: "La sesión no es válida." },
        { status: 401 },
      );
    }

    const formulario = await request.formData();
    const parteId = formulario.get("parteId");
    if (
      typeof parteId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        parteId,
      ) ||
      formulario.has("pdf")
    ) {
      return NextResponse.json(
        { error: "Identificador inválido o PDF externo no permitido." },
        { status: 400 },
      );
    }

    const { data: parte, error: errorParte } = await supabase
      .from("partes")
      .select(
        "id, owner_id, numero, estado, cliente_id, tecnico, descripcion, direccion_intervencion, fecha_creacion, fecha_cierre, cliente_nombre, cliente_nif, cliente_direccion, cliente_telefono",
      )
      .eq("id", parteId)
      .single();

    if (errorParte || !parte) {
      return NextResponse.json(
        { error: "No se ha encontrado el parte." },
        { status: 404 },
      );
    }

    if (parte.estado !== "firmado") {
      return NextResponse.json(
        { error: "Solo se pueden enviar partes firmados." },
        { status: 400 },
      );
    }

    const { data: cliente, error: errorCliente } = await supabase
      .from("clientes")
      .select(
        "nombre, nif, direccion, telefono, email, cliente_emails(email, es_principal)",
      )
      .eq("id", parte.cliente_id)
      .single();

    if (errorCliente || !cliente) {
      return NextResponse.json(
        { error: "No se ha encontrado el cliente." },
        { status: 400 },
      );
    }

    const solicitados = formulario.getAll("destinatarios");
    const correos = cliente.cliente_emails ?? [];
    const principal = correos.find((correo) => correo.es_principal)?.email;
    const candidatos =
      solicitados.length > 0
        ? solicitados
        : [principal || (correos.length === 0 ? cliente.email : null)];

    const destinatarios: string[] = [];
    const vistos = new Set<string>();
    for (const candidato of candidatos) {
      if (typeof candidato !== "string" || /[\r\n]/.test(candidato)) {
        return NextResponse.json(
          { error: "Selecciona destinatarios válidos." },
          { status: 400 },
        );
      }
      const email = candidato.trim();
      if (
        email.length > 254 ||
        !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(
          email,
        )
      ) {
        return NextResponse.json(
          { error: "Hay una dirección de correo no válida." },
          { status: 400 },
        );
      }
      if (!vistos.has(email.toLowerCase())) {
        vistos.add(email.toLowerCase());
        destinatarios.push(email);
      }
    }
    if (!destinatarios.length || destinatarios.length > 20) {
      return NextResponse.json(
        { error: "Selecciona entre 1 y 20 destinatarios." },
        { status: 400 },
      );
    }

    // Reservar una autorización de envío antes de generar el PDF.
    const { data: controlEnvio, error: errorControlEnvio } = await supabase.rpc(
      "autorizar_envio_parte",
      {
        p_parte_id: parte.id,
      },
    );

    if (errorControlEnvio) {
      console.error("Error en el control de envíos:", errorControlEnvio);
      return NextResponse.json(
        {
          error:
            "No se pudo verificar el límite de envíos. Inténtalo más tarde.",
        },
        { status: 503 },
      );
    }

    if (
      controlEnvio?.permitido !== true ||
      controlEnvio?.motivo !== "autorizado"
    ) {
      if (controlEnvio?.permitido === false) {
        switch (controlEnvio.motivo) {
          case "limite_minuto":
            return NextResponse.json(
              {
                error:
                  "Has alcanzado el límite de 3 envíos por minuto. Inténtalo más tarde.",
              },
              { status: 429 },
            );
          case "limite_horario":
            return NextResponse.json(
              {
                error:
                  "Has alcanzado el límite de 20 envíos por hora. Inténtalo más tarde.",
              },
              { status: 429 },
            );
          case "limite_diario":
            return NextResponse.json(
              {
                error:
                  "Has alcanzado el límite de 50 envíos en 24 horas. Inténtalo más tarde.",
              },
              { status: 429 },
            );
          case "parte_repetido":
            return NextResponse.json(
              {
                error:
                  "Espera al menos 30 segundos entre envíos del mismo parte.",
              },
              { status: 429 },
            );
          case "sin_autenticacion":
            return NextResponse.json(
              { error: "La sesión no es válida." },
              { status: 401 },
            );
          case "sin_permiso":
            return NextResponse.json(
              { error: "No tienes permiso para enviar partes." },
              { status: 403 },
            );
          case "parte_no_autorizado":
            return NextResponse.json(
              { error: "No se ha encontrado un parte firmado autorizado." },
              { status: 404 },
            );
        }
      }
      console.error("Respuesta inesperada del control de envíos.");
      return NextResponse.json(
        {
          error:
            "No se pudo verificar el límite de envíos. Inténtalo más tarde.",
        },
        { status: 503 },
      );
    }

    const [jornadas, materiales, firmas] = await Promise.all([
      supabase
        .from("jornadas")
        .select("fecha, horas, notas", { count: "exact" })
        .eq("parte_id", parte.id)
        .eq("owner_id", parte.owner_id)
        .order("fecha", { ascending: true })
        .order("id"),
      supabase
        .from("materiales")
        .select("descripcion, cantidad, unidad", { count: "exact" })
        .eq("parte_id", parte.id)
        .eq("owner_id", parte.owner_id)
        .order("id"),
      supabase
        .from("firmas")
        .select("ruta_firma_tecnico, ruta_firma_cliente")
        .eq("parte_id", parte.id)
        .eq("owner_id", parte.owner_id)
        .single(),
    ]);
    if (
      jornadas.error ||
      materiales.error ||
      firmas.error ||
      !firmas.data ||
      !jornadas.data ||
      !materiales.data ||
      jornadas.count !== jornadas.data.length ||
      materiales.count !== materiales.data.length
    ) {
      return NextResponse.json(
        {
          error: "No se pudieron recuperar todos los datos y firmas del parte.",
        },
        { status: 422 },
      );
    }

    const prefijo = `${parte.owner_id}/${parte.id}/`;
    async function descargarFirma(ruta: string | null) {
      if (
        !ruta ||
        !ruta.startsWith(prefijo) ||
        !/^[^/\\]+\.png$/i.test(ruta.slice(prefijo.length))
      ) {
        throw new Error("Ruta de firma inválida.");
      }
      const { data, error } = await supabase.storage
        .from("firmas")
        .download(ruta);
      if (error || !data || data.size < 8 || data.size > 2 * 1024 * 1024) {
        throw new Error("Imagen de firma no disponible o demasiado grande.");
      }
      const buffer = Buffer.from(await data.arrayBuffer());
      if (
        !buffer
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ) {
        throw new Error("La firma no es un PNG válido.");
      }
      return `data:image/png;base64,${buffer.toString("base64")}`;
    }

    const clientePDF =
      parte.cliente_nombre !== null
        ? {
            nombre: parte.cliente_nombre,
            nif: parte.cliente_nif,
            direccion: parte.cliente_direccion,
            telefono: parte.cliente_telefono,
            email: cliente.email,
          }
        : cliente;

    let contenidoPDF: Buffer;
    try {
      if (firmas.data.ruta_firma_tecnico === firmas.data.ruta_firma_cliente) {
        throw new Error("Las rutas de ambas firmas deben ser distintas.");
      }
      const [firmaTecnico, firmaCliente] = await Promise.all([
        descargarFirma(firmas.data.ruta_firma_tecnico),
        descargarFirma(firmas.data.ruta_firma_cliente),
      ]);
      contenidoPDF = Buffer.from(
        generarPartePDFArrayBuffer(
          {
            numero: parte.numero,
            cliente: clientePDF,
            tecnico: parte.tecnico ?? "",
            descripcion: parte.descripcion ?? "",
            direccion_intervencion: parte.direccion_intervencion ?? "",
            estado: "Firmado",
            fecha_creacion: parte.fecha_creacion,
            fecha_cierre: parte.fecha_cierre,
            jornadas: jornadas.data,
            materiales: materiales.data,
            firmaTecnico,
            firmaCliente,
          },
          { exigirFirmas: true },
        ),
      );
      if (contenidoPDF.length > 10 * 1024 * 1024) {
        throw new Error("PDF demasiado grande.");
      }
    } catch (errorPDF) {
      console.error("Error al generar PDF del parte:", errorPDF);
      return NextResponse.json(
        { error: "No se pudo generar el PDF con las firmas originales." },
        { status: 422 },
      );
    }

    const opcionesCorreo = {
      from: remitente,
      to: destinatarios,
      subject: `Copia del parte de trabajo ${parte.numero}`,
      html: `
        <p>Hola ${escaparHTML(clientePDF.nombre)},</p>
        <p>Adjuntamos una copia del parte de trabajo
        <strong>${escaparHTML(String(parte.numero))}</strong>,
        firmado por ambas partes.</p>
        <p>Gracias por confiar en TELETECNICS S.L.</p>
      `,
      attachments: [
        {
          filename: `Parte-${parte.numero}.pdf`,
          content: contenidoPDF,
          contentType: "application/pdf",
        },
      ],
    };

    // Preparar una copia completa del correo en formato MIME.
    const transportadorArchivo = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
      newline: "unix",
    });

    const correoPreparado = await transportadorArchivo.sendMail(opcionesCorreo);

    const mensajeMime = correoPreparado.message;

    if (!Buffer.isBuffer(mensajeMime)) {
      throw new Error("No se pudo preparar la copia del correo.");
    }

    // Enviar el correo al cliente mediante SMTP.
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPassword,
      },
    });

    const resultadoSMTP = await transporter.sendMail(opcionesCorreo);
    const rechazados = resultadoSMTP.rejected ?? [];

    // Guardar una copia en la carpeta Enviados mediante IMAP.
    let copiaGuardada = false;

    try {
      if (imapHost && imapUser && imapPassword) {
        const imap = new ImapFlow({
          host: imapHost,
          port: imapPort,
          secure: imapPort === 993,
          auth: {
            user: imapUser,
            pass: imapPassword,
          },
          logger: false,
        });

        try {
          await imap.connect();

          const carpetas = await imap.list();

          const carpetaEnviados = carpetas.find(
            (carpeta) => carpeta.specialUse === "\\Sent",
          );

          if (!carpetaEnviados) {
            throw new Error(
              "No se ha encontrado la carpeta de enviados en IONOS.",
            );
          }

          await imap.append(carpetaEnviados.path, mensajeMime, ["\\Seen"]);

          copiaGuardada = true;
        } finally {
          if (imap.usable) {
            await imap.logout();
          }
        }
      }
    } catch (errorIMAP) {
      console.error("Error al guardar copia IMAP:", errorIMAP);
    }

    return NextResponse.json({
      mensaje:
        rechazados.length > 0
          ? "Envío parcial: el servidor rechazó algunos destinatarios. No repitas el envío completo."
          : copiaGuardada
            ? "Correo enviado y copia guardada en Enviados."
            : "Correo enviado, pero no se ha podido guardar la copia.",
      copiaGuardada,
      rechazados,
    });
  } catch (error) {
    console.error("Error al enviar el parte:", error);

    return NextResponse.json(
      { error: "Se ha producido un error al enviar el correo." },
      { status: 500 },
    );
  }
}
