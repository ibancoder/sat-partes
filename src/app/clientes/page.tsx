"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Correo = { id: string; email: string; es_principal: boolean };

type Cliente = {
  id: string;
  owner_id: string;
  nombre: string;
  nif: string | null;
  direccion: string | null;
  telefono: string | null;
  notas: string | null;
  cliente_emails: Correo[];
};

const formularioVacio = {
  nombre: "",
  nif: "",
  direccion: "",
  telefono: "",
  notas: "",
};

export default function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [formulario, setFormulario] = useState(formularioVacio);
  const [editando, setEditando] = useState<string | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [usuario, setUsuario] = useState<string | null>(null);
  const [rol, setRol] = useState<"admin" | "trabajador" | null>(null);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [correoNuevo, setCorreoNuevo] = useState("");
  const [correoEditando, setCorreoEditando] = useState<string | null>(null);
  const clienteActual = clientes.find((c) => c.id === editando);
  const correos = clienteActual?.cliente_emails ?? [];

  function puedeEditar(cliente: Cliente) {
    return (
      !!usuario &&
      (rol === "admin" ||
        (rol === "trabajador" && cliente.owner_id === usuario))
    );
  }

  async function cargarClientes() {
    const { data, error } = await supabase
      .from("clientes")
      .select(
        "id, owner_id, nombre, nif, direccion, telefono, notas, cliente_emails(id, email, es_principal)",
      )
      .order("nombre", { ascending: true });

    if (error) {
      setError(error.message);
      return;
    }

    setClientes(data ?? []);
  }

  useEffect(() => {
    async function iniciar() {
      try {
        const { data, error } = await supabase.auth.getUser();

        if (error || !data.user) {
          return;
        }

        const { data: perfil, error: errorRol } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", data.user.id)
          .single();

        setUsuario(data.user.id);
        if (
          errorRol ||
          (perfil?.role !== "admin" && perfil?.role !== "trabajador")
        ) {
          setError("No se ha podido verificar un rol autorizado.");
          return;
        }
        setRol(perfil.role);
        await cargarClientes();
      } catch {
        setError("No se ha podido cargar la sección Clientes.");
      } finally {
        setCargando(false);
      }
    }

    iniciar();
  }, []);

  function nuevoCliente() {
    if (!usuario || !rol || guardando) return;
    setFormulario({ ...formularioVacio });
    setEditando(null);
    setError("");
    setMensaje("");
    setCorreoNuevo("");
    setCorreoEditando(null);
    setMostrarFormulario(true);
  }

  function editarCliente(cliente: Cliente) {
    if (!puedeEditar(cliente) || guardando) return;
    setFormulario({
      nombre: cliente.nombre,
      nif: cliente.nif ?? "",
      direccion: cliente.direccion ?? "",
      telefono: cliente.telefono ?? "",
      notas: cliente.notas ?? "",
    });

    setEditando(cliente.id);
    setError("");
    setMensaje("");
    setCorreoNuevo("");
    setCorreoEditando(null);
    setMostrarFormulario(true);
  }

  function cancelar() {
    setMostrarFormulario(false);
    setEditando(null);
    setFormulario({ ...formularioVacio });
    setError("");
  }

  async function guardarCliente() {
    if (guardando || !usuario || !rol) return;
    if (editando && (!clienteActual || !puedeEditar(clienteActual))) {
      setError("No tienes permiso para editar este cliente.");
      return;
    }

    if (!formulario.nombre.trim()) {
      setError("Introduce el nombre del cliente.");
      return;
    }

    setGuardando(true);
    setError("");
    setMensaje("");

    const datos = {
      nombre: formulario.nombre.trim(),
      nif: formulario.nif.trim().toUpperCase() || null,
      direccion: formulario.direccion.trim(),
      telefono: formulario.telefono.trim() || null,
      notas: formulario.notas.trim() || null,
    };

    try {
      const resultado = editando
        ? await supabase
            .from("clientes")
            .update(datos)
            .eq("id", editando)
            .select("id")
            .single()
        : await supabase
            .from("clientes")
            .insert({
              ...datos,
              owner_id: usuario,
            })
            .select("id")
            .single();

      if (resultado.error) {
        setError(resultado.error.message);
        return;
      }

      setMensaje(
        editando
          ? "Cliente actualizado correctamente."
          : "Cliente creado correctamente.",
      );

      await cargarClientes();
      setEditando(resultado.data.id);
    } catch {
      setError("No se ha podido guardar el cliente.");
    } finally {
      setGuardando(false);
    }
  }

  async function gestionarCorreo(
    accion: "guardar" | "principal" | "eliminar",
    correo?: Correo,
  ) {
    if (guardando || !clienteActual) return;
    if (!puedeEditar(clienteActual)) {
      setError("No tienes permiso para gestionar estos correos.");
      return;
    }
    const cliente = clienteActual;
    const email = correoNuevo.trim();
    if (
      accion === "guardar" &&
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    ) {
      setError("Introduce una dirección de correo válida.");
      return;
    }
    if (
      accion === "eliminar" &&
      !window.confirm("¿Eliminar este correo electrónico?")
    )
      return;
    setGuardando(true);
    setError("");
    setMensaje("");
    try {
      if (accion === "guardar") {
        const resultado = correoEditando
          ? await supabase
              .from("cliente_emails")
              .update({ email })
              .eq("id", correoEditando)
              .eq("cliente_id", cliente.id)
              .select("id")
              .single()
          : await supabase
              .from("cliente_emails")
              .insert({
                cliente_id: cliente.id,
                owner_id: cliente.owner_id,
                email,
                es_principal: correos.length === 0,
              })
              .select("id")
              .single();
        if (resultado.error) throw resultado.error;
        setCorreoNuevo("");
        setCorreoEditando(null);
      } else if (correo && accion === "eliminar") {
        const resultado = await supabase
          .from("cliente_emails")
          .delete()
          .eq("id", correo.id)
          .eq("cliente_id", cliente.id)
          .select("id")
          .single();
        if (resultado.error) throw resultado.error;
        setCorreoNuevo("");
        setCorreoEditando(null);
      } else if (correo && accion === "principal") {
        const anterior = await supabase
          .from("cliente_emails")
          .update({ es_principal: false })
          .eq("cliente_id", cliente.id)
          .eq("es_principal", true);
        if (anterior.error) throw anterior.error;
        const resultado = await supabase
          .from("cliente_emails")
          .update({ es_principal: true })
          .eq("id", correo.id)
          .eq("cliente_id", cliente.id)
          .select("id")
          .single();
        if (resultado.error) throw resultado.error;
      }
      setMensaje("Correos actualizados correctamente.");
    } catch (e) {
      const detalle = e as { code?: string; message?: string };
      setError(
        detalle.code === "23505"
          ? "Correo duplicado o conflicto con el correo principal."
          : (detalle.message ?? "No se ha podido actualizar el correo."),
      );
    } finally {
      await cargarClientes();
      setGuardando(false);
    }
  }

  const termino = busqueda.trim().toLowerCase();

  const clientesFiltrados = clientes.filter((cliente) =>
    [
      cliente.nombre,
      cliente.nif,
      cliente.direccion,
      cliente.telefono,
      cliente.notas,
      ...cliente.cliente_emails.map((correo) => correo.email),
    ].some((valor) => (valor ?? "").toLowerCase().includes(termino)),
  );

  const estiloInput =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600";

  if (cargando) {
    return (
      <main className="min-h-screen bg-slate-100 p-6 text-slate-900">
        Cargando clientes...
      </main>
    );
  }

  if (!usuario) {
    return (
      <main className="min-h-screen bg-slate-100 p-6 text-slate-900">
        <p className="mb-4">Debes iniciar sesión para acceder a Clientes.</p>

        <Link href="/" className="rounded-lg bg-slate-900 px-4 py-2 text-white">
          Volver al inicio
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-slate-900 text-white">
        <div className="mx-auto max-w-5xl px-4 py-5">
          <p className="text-sm text-slate-300">TELETECNICS · SAT</p>

          <h1 className="mt-1 text-2xl font-bold">Gestión de clientes</h1>

          <Link
            href="/"
            className="mt-3 inline-block text-sm text-slate-300 hover:text-white"
          >
            ← Volver a partes de trabajo
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Clientes ({clientes.length})</h2>

          <button
            type="button"
            onClick={nuevoCliente}
            disabled={guardando || !rol}
            className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            + Nuevo cliente
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
            {error}
          </div>
        )}

        {mensaje && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-green-700">
            {mensaje}
          </div>
        )}

        {mostrarFormulario && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold">
              {editando ? "Editar cliente" : "Nuevo cliente"}
            </h2>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Nombre del cliente *
              </label>

              <input
                className={estiloInput}
                value={formulario.nombre}
                disabled={guardando}
                onChange={(e) =>
                  setFormulario({
                    ...formulario,
                    nombre: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                NIF / CIF
              </label>

              <input
                className={estiloInput}
                value={formulario.nif}
                placeholder="B12345678"
                disabled={guardando}
                onChange={(e) =>
                  setFormulario({
                    ...formulario,
                    nif: e.target.value.toUpperCase(),
                  })
                }
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Dirección
              </label>

              <input
                className={estiloInput}
                value={formulario.direccion}
                disabled={guardando}
                onChange={(e) =>
                  setFormulario({
                    ...formulario,
                    direccion: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Teléfono</label>

              <input
                type="tel"
                className={estiloInput}
                value={formulario.telefono}
                disabled={guardando}
                onChange={(e) =>
                  setFormulario({
                    ...formulario,
                    telefono: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Notas</label>

              <textarea
                rows={3}
                className={estiloInput}
                value={formulario.notas}
                disabled={guardando}
                onChange={(e) =>
                  setFormulario({
                    ...formulario,
                    notas: e.target.value,
                  })
                }
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={guardarCliente}
                disabled={guardando}
                className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {guardando ? "Guardando..." : "Guardar cliente"}
              </button>

              <button
                type="button"
                onClick={cancelar}
                disabled={guardando}
                className="rounded-lg border border-slate-300 px-4 py-2 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancelar
              </button>
            </div>
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <h3 className="font-bold">Correos electrónicos</h3>
              {!clienteActual ? (
                <p className="text-sm text-slate-600">
                  Guarda primero la ficha para añadir correos.
                </p>
              ) : (
                <>
                  <p className="text-sm text-slate-600">
                    Los cambios de correos se guardan inmediatamente.
                  </p>
                  {correos.length === 0 && (
                    <p className="text-sm text-slate-500">
                      Sin correos registrados.
                    </p>
                  )}
                  {[...correos]
                    .sort(
                      (a, b) =>
                        Number(b.es_principal) - Number(a.es_principal) ||
                        a.email.localeCompare(b.email),
                    )
                    .map((correo) => (
                      <div
                        key={correo.id}
                        className="space-y-2 rounded-lg border border-slate-200 p-3"
                      >
                        <p className="break-all font-medium">{correo.email}</p>
                        {correo.es_principal && (
                          <p className="text-sm font-medium text-green-700">
                            Correo principal
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2 text-sm">
                          {!correo.es_principal && (
                            <button
                              type="button"
                              disabled={guardando}
                              onClick={() =>
                                gestionarCorreo("principal", correo)
                              }
                              className="rounded border px-2 py-1"
                            >
                              Establecer como principal
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={guardando}
                            onClick={() => {
                              setCorreoEditando(correo.id);
                              setCorreoNuevo(correo.email);
                            }}
                            className="rounded border px-2 py-1"
                          >
                            Editar correo
                          </button>
                          <button
                            type="button"
                            disabled={guardando}
                            onClick={() => gestionarCorreo("eliminar", correo)}
                            className="rounded border border-red-200 px-2 py-1 text-red-700"
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    ))}
                  <input
                    type="email"
                    aria-label="Correo electrónico"
                    className={estiloInput}
                    value={correoNuevo}
                    disabled={guardando}
                    placeholder="correo@example.com"
                    onChange={(e) => setCorreoNuevo(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => gestionarCorreo("guardar")}
                      className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                    >
                      {correoEditando ? "Guardar correo" : "+ Añadir correo"}
                    </button>
                    {correoEditando && (
                      <button
                        type="button"
                        disabled={guardando}
                        onClick={() => {
                          setCorreoEditando(null);
                          setCorreoNuevo("");
                        }}
                        className="rounded-lg border px-3 py-2"
                      >
                        Cancelar edición de correo
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        <input
          type="search"
          placeholder="Buscar por nombre, NIF/CIF, dirección, teléfono o email..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className={estiloInput}
        />

        <div className="space-y-3">
          {clientesFiltrados.length === 0 && (
            <div className="rounded-xl bg-white p-5 text-center text-slate-500">
              No se han encontrado clientes.
            </div>
          )}

          {clientesFiltrados.map((cliente) => (
            <article
              key={cliente.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-lg font-bold">
                    {cliente.nombre}
                  </h3>

                  {cliente.nif && (
                    <p className="mt-1 text-sm text-slate-600">
                      NIF / CIF: {cliente.nif}
                    </p>
                  )}

                  {cliente.direccion && (
                    <p className="mt-1 text-sm text-slate-600">
                      {cliente.direccion}
                    </p>
                  )}

                  {cliente.telefono && (
                    <p className="mt-1 text-sm text-slate-600">
                      Tel. {cliente.telefono}
                    </p>
                  )}

                  <div className="mt-2 space-y-1 text-sm text-slate-600">
                    {cliente.cliente_emails.map((correo) => (
                      <p key={correo.id} className="break-all">
                        {correo.email}
                        {correo.es_principal ? " (Principal)" : ""}
                      </p>
                    ))}
                    {cliente.cliente_emails.length === 0 && (
                      <p>Sin correos registrados</p>
                    )}
                  </div>
                  {cliente.notas && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-500">
                      {cliente.notas}
                    </p>
                  )}
                </div>

                {puedeEditar(cliente) ? (
                  <button
                    type="button"
                    onClick={() => editarCliente(cliente)}
                    disabled={guardando}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50"
                  >
                    Editar
                  </button>
                ) : (
                  <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">
                    Solo lectura
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}
