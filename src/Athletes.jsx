import AthleteRegistrations from "./AthleteRegistrations.jsx";
import DeleteRecordButton from "./DeleteRecordButton.jsx";
import { useLocalPagination } from "./data/useLocalPagination.js";
import ServerPagination from "./ServerPagination.jsx";
import { useServerFilters } from "./data/useServerFilters.js";
import PersonPhoto from "./PersonPhoto.jsx";
import PersonIdentityFields from "./PersonIdentityFields.jsx";
import { personDataIssues, validCpf } from "./personData.js";
import React, { useState, useEffect } from "react";
import {
  Users,
  Plus,
  Search,
  Check,
  X,
  Pencil,
  FilterX,
} from "lucide-react";
import { athleteEventPending } from "./eventRequirements.js";
import EventAthleteForm from "./EventAthleteForm.jsx";
import { initialSchools } from "./Schools.jsx";
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export default function Athletes({
  remote,
  readOnly = false,
  schoolId,
  event,
  records: providedRecords,
  schools: providedSchools,
  onPersist,
  onDelete,
  loadRegistrations,
  onDocumentDownload,
  connected = false,
  routeAction,
  routeRecordId,
  onOpenRecord,
  onCloseRecord,
}) {
  const [localRecords, setRecords] = useState(() => {
      if (providedRecords) return [];
      try {
        const saved = JSON.parse(localStorage.getItem("siep-athletes"));
        return Array.isArray(saved) ? saved : [];
      } catch {
        return [];
      }
    }),
    [query, setQuery] = useState(remote?.filters.query || ""),
    [schoolFilter, setSchoolFilter] = useState(remote?.filters.schoolId || schoolId || ""),
    [editing, setEditing] = useState(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const records = providedRecords || localRecords;
  const [busy, setBusy] = useState(false);
  let schools;
  try {
    const saved = JSON.parse(localStorage.getItem("siep-schools"));
    schools =
      providedSchools || (Array.isArray(saved) ? saved : initialSchools);
  } catch {
    schools = providedSchools || initialSchools;
  }
  useEffect(() => {
    if (!onOpenRecord) return;
    if (routeAction === "new") setEditing(schoolId ? { schoolId } : {});
    else if (routeAction === "edit")
      setEditing(records.find((r) => r.id === routeRecordId) || null);
    else setEditing(null);
    setError("");
  }, [routeAction, routeRecordId]);
  useEffect(() => {
    if(routeAction === "edit" && !editing && routeRecordId) setEditing(records.find(r=>r.id===routeRecordId) || null);
  }, [records,routeAction,routeRecordId]);
  const [photoChange, setPhotoChange] = useState(undefined);
  useEffect(() => setPhotoChange(undefined), [routeAction, routeRecordId]);
  const closeRecord = () => {
    setPhotoChange(undefined);
    setEditing(null);
    onCloseRecord?.();
  };
  const schoolName = (r) =>
    schools.find((s) => s.id === r.schoolId)?.name || r.school;
  const persist = async (next, entry, options) => {
    try {
      if (onPersist) await onPersist(entry, options);
      else localStorage.setItem("siep-athletes", JSON.stringify(next));
      setRecords(next);
      setError("");
      return true;
    } catch (error) {
      setError(
        onPersist
          ? error.message
          : "Não foi possível salvar no navegador. Verifique o espaço disponível e tente novamente.",
      );
      return false;
    }
  };
  const open = (r) => {
    if (onOpenRecord) {
      onOpenRecord(r);
      return;
    }
    setEditing(r);
    setError("");
    setMessage("");
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    for (const k of Object.keys(data)) data[k] = data[k].trim();
    if (schoolId) data.schoolId = schoolId;
    data.cpf = data.cpf.replace(/\D/g, "");
    if (!data.name) {
      setError("Informe o nome do atleta.");
      return;
    }
    const coreIssues = personDataIssues(data);
    if (coreIssues.length) {
      setError(coreIssues.join(" "));
      return;
    }
    const school = schools.find((s) => s.id === data.schoolId);
    if (!school || (school.archived && editing.schoolId !== school.id)) {
      setError("Selecione uma escola ativa.");
      return;
    }
    if (data.cpf && !validCpf(data.cpf)) {
      setError("Informe um CPF válido ou deixe o campo vazio.");
      return;
    }
    if (
      data.cpf &&
      records.some(
        (r) =>
          r.id !== editing.id &&
          (!connected || r.personId !== editing.personId) &&
          r.cpf === data.cpf,
      )
    ) {
      setError(
        "Este CPF já está cadastrado. Consulte também os atletas de outras escolas.",
      );
      return;
    }
    if (
      data.birth &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(data.birth) ||
        data.birth > today() ||
        data.birth < "1900-01-01")
    ) {
      setError("Informe uma data de nascimento válida, entre 1900 e hoje.");
      return;
    }
    if (schoolId && data.schoolId !== schoolId) {
      setError("Selecione a escola desta área.");
      return;
    }
    const entry = {
      ...editing,
      ...data,
      id: editing.id || crypto.randomUUID(),
      school: school.name,
      archived: editing.archived || false,
      updatedAt: new Date().toISOString(),
    };
    setBusy(true);
    if (
      await persist(
        editing.id
          ? records.map((r) => (r.id === editing.id ? entry : r))
          : [...records, entry],
        entry,
        { photo: photoChange },
      )
    ) {
      closeRecord();
      setMessage(
        connected ? "Atleta salvo no banco." : "Atleta salvo neste navegador.",
      );
    }
    setBusy(false);
  };
  const scoped = records.filter((r) => !schoolId || r.schoolId === schoolId);
  useServerFilters(remote, {query, schoolId:schoolFilter, status:"active"});
  const shown = remote ? records : scoped.filter(
    (r) =>
      (!schoolFilter || r.schoolId === schoolFilter) &&
      !r.archived &&
      normalize(
        [r.name, r.cpf, schoolName(r)].join(" ").replace(/[.\-]/g, ""),
      ).includes(normalize(query.replace(/[.\-]/g, ""))),
  );
  const localPage = useLocalPagination(remote ? [] : shown);
  const total = remote?.total ?? shown.length;
  const filtersChanged = !!query || (!schoolId && !!schoolFilter);
  return (
    <section className="athlete-directory">
      {message && (
        <div className="school-success" role="status">
          <Check size={16} />
          {message}
        </div>
      )}
      {error && !editing && (
        <p className="school-error" role="alert">
          {error}
        </p>
      )}
      <div className="panel athlete-directory-panel">
        <div className="athlete-directory-heading">
          <h2>Cadastros <span>{total} {total === 1 ? "atleta" : "atletas"}</span></h2>
          <button
            type="button"
            className="primary"
            disabled={readOnly}
            onClick={() => open(schoolId ? { schoolId } : {})}
          >
            <Plus size={17} />
            Cadastrar atleta
          </button>
        </div>
        <div className="school-tools athlete-directory-filters">
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Buscar atletas"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={schoolId ? "Nome ou CPF" : "Nome, CPF ou escola"}
            />
          </label>
          {!schoolId && (
            <select
              disabled={!!schoolId}
              aria-label="Filtrar por escola"
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
            >
              <option value="">Todas as escolas</option>
              {schools
                .filter((s) => !schoolId || s.id === schoolId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          )}
          {filtersChanged && (
            <button type="button" className="secondary" onClick={() => {
              setQuery("");
              setSchoolFilter(schoolId || "");
            }}>
              <FilterX size={15} />
              Limpar filtros
            </button>
          )}
        </div>
        <ServerPagination {...(remote || localPage.pagination)} />
        <div className="table-scroll athlete-directory-scroll" role="region" aria-label="Tabela de atletas" tabIndex={0}>
          <table className="athlete-directory-table" aria-label="Cadastros de atletas" aria-busy={remote?.loading || undefined}>
            <thead>
              <tr>
                <th scope="col">Atleta</th>
                {!schoolId && <th scope="col">Escola</th>}
                <th scope="col">Nascimento</th>
                <th scope="col">CPF</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(remote ? shown : localPage.rows).map((r) => {
                const profile = event && r.eventProfiles?.[String(event.id)];
                const complete = profile?.status === "complete" && !athleteEventPending(r, event).length;
                const [tone, label] = !event ? ["live", "Ativo"]
                  : !profile ? ["draft", "Não cadastrado neste evento"]
                  : complete ? ["live", "Cadastro completo"] : ["warning", "Cadastro em rascunho"];
                return (
                  <tr key={r.id}>
                    <th scope="row">
                      <div className="athlete-directory-person">
                        <span className="avatar pastel" aria-hidden="true">
                          {r.name.trim().split(/\s+/).slice(0, 2).map((name) => name[0]).join("")}
                        </span>
                        <span>{r.name}</span>
                      </div>
                    </th>
                    {!schoolId && <td>{schoolName(r) || "—"}</td>}
                    <td>{r.birth ? r.birth.split("-").reverse().join("/") : "—"}</td>
                    <td>{r.cpf ? `***.***.***-${r.cpf.slice(-2)}` : "—"}</td>
                    <td><span className={`tag ${tone}`}>{label}</span></td>
                    <td>
                      <div className="school-actions">
                        <button type="button" className="secondary" disabled={readOnly} aria-label={`Editar ${r.name}`} onClick={() => open(r)}>
                          <Pencil size={14} /> Editar
                        </button>
                        {loadRegistrations && <AthleteRegistrations record={r} load={loadRegistrations} />}
                        {!readOnly && onDelete && <DeleteRecordButton record={r} onDelete={onDelete} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={schoolId ? 5 : 6}>
                    <div className="empty">
                      <Users size={28} />
                      <h3>{remote?.loading ? "Carregando atletas…" : filtersChanged ? "Nenhum atleta encontrado" : "Nenhum atleta cadastrado"}</h3>
                      {!remote?.loading && <p>{filtersChanged ? "Altere os filtros para buscar novamente." : "Use Cadastrar atleta para começar."}</p>}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {!readOnly && editing && event && (
        <EventAthleteForm
          connected={connected}
          onDocumentDownload={onDocumentDownload}
          event={event}
          schoolId={schoolId}
          schoolName={schools.find((s) => s.id === schoolId)?.name || ""}
          athlete={editing}
          records={records}
          onClose={closeRecord}
          onSave={async (entry, options) => {
            if (connected) {
              await onPersist(entry, options);
              closeRecord();
              setMessage("Cadastro salvo para " + event.name);
              return true;
            }
            if (
              !(await persist(
                editing.id
                  ? records.map((r) => (r.id === editing.id ? entry : r))
                  : [...records, entry],
                entry,
                options,
              ))
            )
              return false;
            closeRecord();
            setMessage("Cadastro salvo para " + event.name);
            return true;
          }}
        />
      )}
      {!readOnly && editing && !event && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="athlete-title"
          >
            <button
              className="close"
              aria-label="Fechar cadastro"
              onClick={closeRecord}
            >
              <X />
            </button>
            <span className="eyebrow">CADASTRO DE ATLETAS</span>
            <h2 id="athlete-title">
              {editing.id ? "Editar atleta" : "Cadastrar atleta"}
            </h2>
            <p>
              Dados básicos reutilizáveis. Documentos e demais exigências serão
              solicitados na inscrição de cada evento.
            </p>
            <form onSubmit={save}>
              {connected && <PersonPhoto photo={editing.photo} value={photoChange} onChange={setPhotoChange} disabled={busy} />}
              <label>
                Nome completo *
                <input
                  autoFocus
                  required
                  name="name"
                  maxLength={150}
                  defaultValue={editing.name || ""}
                />
              </label>
              {schoolId ? (
                <div className="info-box">
                  <div>
                    <strong>
                      Escola:{" "}
                      {schools.find((s) => s.id === schoolId)?.name ||
                        "Escola indisponível"}
                    </strong>
                    <br />O atleta será vinculado automaticamente à escola desta
                    área.
                  </div>
                </div>
              ) : (
                <label>
                  Escola *
                  <select
                    name="schoolId"
                    required
                    defaultValue={editing.schoolId || ""}
                  >
                    <option value="" disabled>
                      Selecione uma escola
                    </option>
                    {schools
                      .filter(
                        (s) =>
                          (!schoolId || s.id === schoolId) &&
                          (!s.archived || s.id === editing.schoolId),
                      )
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {!schools.some((s) => !s.archived) && !editing.id && (
                <p className="school-error">
                  Cadastre uma escola antes de cadastrar atletas.
                </p>
              )}
              <PersonIdentityFields person={editing} />
              {error && (
                <p className="school-error" role="alert">
                  {error}
                </p>
              )}
              <div className="school-form-footer">
                <button
                  type="button"
                  className="secondary"
                  onClick={closeRecord}
                >
                  Cancelar
                </button>
                <button className="primary" type="submit" disabled={busy}>
                  <Check size={16} />
                  Salvar atleta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
