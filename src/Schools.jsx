import DeleteRecordButton from "./DeleteRecordButton.jsx";
import ServerPagination from "./ServerPagination.jsx";
import { useLocalPagination } from "./data/useLocalPagination.js";
import React, { useState } from "react";
import {
  School,
  Search,
  Plus,
  Pencil,
  X,
  Check,
  MapPin,
} from "lucide-react";
export const initialSchools = [
  "Escola Estadual Monteiro Lobato",
  "Escola Estadual Ana Libória",
  "Colégio Estadual Militarizado",
].map((name, i) => ({
  id: String(i),
  name,
  city: "Boa Vista",
  inep: "",
  address: "",
  email: "",
  phone: "",
  archived: false,
  example: true,
}));
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export default function Schools({
  records,
  onSaveSchool,
  onDelete,
  readOnly = false,
  onOpenSchool,
}) {
  const [localSchools, setSchools] = useState(() => {
      if (records) return [];
      try {
        const saved = JSON.parse(localStorage.getItem("siep-schools"));
        return Array.isArray(saved) ? saved : initialSchools;
      } catch {
        return initialSchools;
      }
    }),
    [query, setQuery] = useState(""),
    [editing, setEditing] = useState(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const schools = records || localSchools;
  const [busy, setBusy] = useState(false),
    [draftId, setDraftId] = useState(null);
  const persist = async (next, entry, exists) => {
    try {
      if (onSaveSchool) {
        await onSaveSchool(entry, exists);
      } else localStorage.setItem("siep-schools", JSON.stringify(next));
      setSchools(next);
      setError("");
      return true;
    } catch (error) {
      setError(
        onSaveSchool
          ? error.message
          : "Não foi possível salvar no navegador. Verifique o espaço disponível e tente novamente.",
      );
      return false;
    }
  };
  const open = (school) => {
    setDraftId(crypto.randomUUID());
    setEditing(school);
    setError("");
    setMessage("");
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const data = Object.fromEntries(
      [...form.entries()].map(([k, v]) => [k, v.trim()]),
    );
    if (!data.name || !data.city) {
      setError("Preencha o nome da escola e o município.");
      return;
    }
    if (data.inep && !/^\d{8}$/.test(data.inep)) {
      setError("O código INEP deve conter 8 números.");
      return;
    }
    if (
      data.inep &&
      schools.some((s) => s.id !== editing.id && s.inep === data.inep)
    ) {
      setError(
        "Já existe uma escola com este código INEP.",
      );
      return;
    }
    const entry = {
      ...editing,
      ...data,
      id: editing.id || draftId,
      archived: editing.archived || false,
      example: false,
    };
    setBusy(true);
    if (
      await persist(
        editing.id
          ? schools.map((s) => (s.id === editing.id ? entry : s))
          : [...schools, entry],
        entry,
        !!editing.id,
      )
    ) {
      setEditing(null);
      setMessage(
        onSaveSchool
          ? "Escola salva no banco."
          : "Escola salva neste navegador.",
      );
    }
    setBusy(false);
  };
  const shown = schools.filter(
    (s) =>
      !s.archived &&
      normalize([s.name, s.city, s.inep].join(" ")).includes(normalize(query)),
  );
  const {rows, pagination} = useLocalPagination(shown);
  return (
    <section className="schools-page">
      {message && (
        <div className="school-success" role="status">
          <Check size={16} />
          {message}
        </div>
      )}
      {error && !editing && (
        <p role="alert" className="school-error">
          {error}
        </p>
      )}
      <div className="panel">
        <div className="section-title">
          <span className="record-count">
            {shown.length} {shown.length === 1 ? "escola" : "escolas"}
          </span>
          <div className="school-tools">
            {!readOnly && (
              <button className="primary" onClick={() => open({})}>
                <Plus size={17} />
                Cadastrar escola
              </button>
            )}
            <label className="search">
              <Search size={16} />
              <input
                aria-label="Buscar escolas"
                value={query}
                onChange={(e) => {setQuery(e.target.value);pagination.onPage(0);}}
                placeholder="Nome, município ou INEP"
              />
            </label>
          </div>
        </div>
        <div className="school-list">
          {rows.map((s) => (
            <article className="school-row" key={s.id}>
              <span className="stat-icon green">
                <School size={21} />
              </span>
              <div className="school-info">
                <h3>
                  {s.name}{" "}
                  {s.example && <span className="tag draft">Exemplo</span>}
                </h3>
                <p>
                  <MapPin size={12} />
                  {s.city}
                  {s.inep && <> · INEP {s.inep}</>}
                </p>
                {(s.email || s.phone) && (
                  <small>
                    {[s.email, s.phone].filter(Boolean).join(" · ")}
                  </small>
                )}
              </div>
              {!readOnly && (
                <div className="school-actions">
                  {onOpenSchool && (
                    <button
                      className="secondary"
                      onClick={() => onOpenSchool(s)}
                    >
                      Acompanhar
                    </button>
                  )}
                  <button
                    className="secondary"
                    aria-label={`Editar ${s.name}`}
                    onClick={() => open(s)}
                  >
                    <Pencil size={14} />
                    Editar
                  </button>
                      {onDelete && <DeleteRecordButton record={s} onDelete={onDelete} />}
                </div>
              )}
            </article>
          ))}
        </div>
        <ServerPagination {...pagination} />
        {!shown.length && (
          <div className="empty">
            <School size={32} />
            <h3>Nenhuma escola encontrada</h3>
            <p>Altere os filtros ou cadastre uma nova escola.</p>
          </div>
        )}
      </div>
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="school-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close"
              aria-label="Fechar cadastro"
              onClick={() => setEditing(null)}
            >
              <X />
            </button>
            <span className="eyebrow">REDE DE ESCOLAS</span>
            <h2 id="school-title">
              {editing.id ? "Editar escola" : "Cadastrar escola"}
            </h2>
            <p>Preencha os dados da escola. Campos com * são obrigatórios.</p>
            <form onSubmit={save}>
              <label>
                Nome da escola *
                <input
                  autoFocus
                  name="name"
                  required
                  maxLength={160}
                  defaultValue={editing.name || ""}
                />
              </label>
              <div className="form-row">
                <label>
                  Código INEP
                  <input
                    name="inep"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    maxLength={8}
                    title="Informe os 8 números do código INEP"
                    defaultValue={editing.inep || ""}
                    placeholder="8 números (opcional)"
                  />
                </label>
                <label>
                  Município *
                  <input
                    name="city"
                    required
                    maxLength={100}
                    defaultValue={editing.city || ""}
                  />
                </label>
              </div>
              <label>
                Endereço
                <input
                  name="address"
                  maxLength={240}
                  defaultValue={editing.address || ""}
                />
              </label>
              <div className="form-row">
                <label>
                  E-mail de contato
                  <input
                    type="email"
                    name="email"
                    maxLength={160}
                    defaultValue={editing.email || ""}
                  />
                </label>
                <label>
                  Telefone
                  <input
                    type="tel"
                    name="phone"
                    maxLength={25}
                    defaultValue={editing.phone || ""}
                  />
                </label>
              </div>
              {error && (
                <p className="school-error" role="alert">
                  {error}
                </p>
              )}
              <div className="school-form-footer">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditing(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  <Check size={16} />
                  Salvar escola
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
