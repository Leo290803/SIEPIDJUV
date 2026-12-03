import DeleteRecordButton from "./DeleteRecordButton.jsx";
import ServerPagination from "./ServerPagination.jsx";
import { useServerFilters } from "./data/useServerFilters.js";
import PersonPhoto from "./PersonPhoto.jsx";
import PersonIdentityFields from "./PersonIdentityFields.jsx";
import { personDataIssues, normalizeCpf } from "./personData.js";
import React, { useState, useEffect } from "react";
import {
  Plus,
  Search,
  Check,
  X,
  Pencil,
} from "lucide-react";
import { initialSchools } from "./Schools.jsx";

const functions = [
  "Técnico",
  "Auxiliar técnico",
  "Preparador físico",
  "Fisioterapeuta",
  "Médico",
  "Coordenador",
  "Gestor escolar",
  "Outro",
];
const normalize = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export function readStaff() {
  try {
    const data = JSON.parse(localStorage.getItem("siep-staff"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
export default function TechnicalStaff({
  remote,
  readOnly = false,
  eventFunctions = [],
  conferenceApi,
  tenant,
  event,
  schoolId,
  records: providedRecords,
  schools: providedSchools,
  onPersist,
  onDelete,
  connected = false,
  routeAction,
  routeRecordId,
  onOpenRecord,
  onCloseRecord,
}) {
  const [localRecords, setRecords] = useState(() =>
    providedRecords ? [] : readStaff(),
  );
  const records = providedRecords || localRecords;
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(remote?.filters.query || "");
  const [schoolFilter, setSchoolFilter] = useState(remote?.filters.schoolId || schoolId || "");
  const [editing, setEditing] = useState(null);
  const [selectedPosition, setSelectedPosition] = useState(null);
  useEffect(() => setSelectedPosition(null), [editing]);
  const requiresCref = normalize((selectedPosition ?? editing?.position ?? "").trim()) === "tecnico";
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [eventStatuses,setEventStatuses]=useState({});
  const [statusRefresh,setStatusRefresh]=useState(0);
  const eventStatusLabel={pending:"Aguardando conferência",approved:"Aprovado no evento",correction_requested:"Correção solicitada",rejected:"Indeferido"};
  const eventId=event?.id;
  const staffIds=records.map(record=>record.personId).filter(Boolean).join(",");
  useEffect(()=>{
    if(!conferenceApi||!eventId||!schoolId||!staffIds)return;
    const controller=new AbortController();
    conferenceApi.staffEventStatus(tenant,eventId,schoolId,staffIds.split(","),controller.signal)
      .then(result=>{if(!controller.signal.aborted)setEventStatuses(result);})
      .catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[conferenceApi,tenant,eventId,schoolId,staffIds,statusRefresh]);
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
  const schoolName = (record) =>
    schools.find((s) => s.id === record.schoolId)?.name || record.school;
  const scoped = records.filter((r) => !schoolId || r.schoolId === schoolId);
  useServerFilters(remote, {query, schoolId:schoolFilter, status:"active"});
  const shown = remote ? records : scoped.filter(
    (r) =>
      (!schoolFilter || r.schoolId === schoolFilter) &&
      !r.archived &&
      normalize(
        [r.name, r.position, r.email, r.registration, schoolName(r)].join(" "),
      ).includes(normalize(query)),
  );
  async function persist(next, entry, options) {
    try {
      const result=onPersist ? await onPersist(entry, options) : null;
      if (!onPersist) localStorage.setItem("siep-staff", JSON.stringify(next));
      setRecords(next);
      setError("");
      return result || {};
    } catch (error) {
      setError(
        onPersist
          ? error.message
          : "Não foi possível salvar no navegador. Verifique o espaço disponível e tente novamente.",
      );
      return false;
    }
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of Object.keys(data)) data[key] = data[key].trim();
    data.cpf = normalizeCpf(data.cpf);
    const coreIssues = personDataIssues(data);
    if (coreIssues.length) {
      setError(coreIssues.join(" "));
      return;
    }
    if (
      records.some(
        (r) =>
          r.id !== editing.id &&
          r.schoolId === data.schoolId &&
          r.cpf === data.cpf,
      )
    ) {
      setError("Este CPF já está cadastrado na comissão técnica desta escola.");
      return;
    }
    if (normalize(data.position) === "tecnico" && !data.registration) {
      setError("Informe o CREF para a função Técnico.");
      return;
    }
    const school = schools.find((s) => s.id === data.schoolId);
    if (!data.name || !data.position) {
      setError("Informe o nome e a função do profissional.");
      return;
    }
    if (
      !school ||
      (school.archived && editing.schoolId !== school.id) ||
      (schoolId && data.schoolId !== schoolId)
    ) {
      setError("Selecione uma escola ativa desta área.");
      return;
    }
    if (
      data.email &&
      records.some(
        (r) =>
          r.id !== editing.id &&
          r.schoolId === data.schoolId &&
          r.email.toLowerCase() === data.email.toLowerCase(),
      )
    ) {
      setError(
        "Já existe um profissional com este e-mail nesta escola.",
      );
      return;
    }
    const entry = {
      ...editing,
      ...data,
      school: school.name,
      id: editing.id || crypto.randomUUID(),
      archived: editing.archived || false,
    };
    setBusy(true);
    const result = await persist(
      editing.id ? records.map((r) => (r.id === editing.id ? entry : r)) : [...records, entry],
      entry,
      {photo:photoChange},
    );
    if(result){
      closeRecord();
      setStatusRefresh(value=>value+1);
      setMessage(connected ? "Profissional salvo no banco." : "Profissional salvo neste navegador.");
    }
    setBusy(false);
  }
  function open(record) {
    if (onOpenRecord) {
      onOpenRecord(record);
      return;
    }
    setEditing(record);
    setError("");
    setMessage("");
  }
  return (
    <section>
      {message && (
        <div className="school-success" role="status">
          <Check size={16} />
          {message}
        </div>
      )}
      <div className="panel">
        <div className="table-toolbar">
          <span className="record-count">
            {remote?.total ?? shown.length}{" "}
            {(remote?.total ?? shown.length) === 1 ? "profissional" : "profissionais"}
          </span>
          <div className="school-tools">
            <button
              className="primary"
              disabled={readOnly}
              onClick={() => open(schoolId ? { schoolId } : {})}
            >
              <Plus size={17} />
              Cadastrar profissional
            </button>
            <label className="search">
              <Search size={16} />
              <input
                aria-label="Buscar profissionais"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nome, função ou registro"
              />
            </label>
            <select
              aria-label="Escola dos profissionais"
              disabled={!!schoolId}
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
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Profissional</th>
                {!schoolId && <th>Escola</th>}
                <th>Função</th>
                <th>Registro</th>
                <th>Contato</th>
                <th>Situação</th>
                {eventId&&<th>Conferência no evento</th>}
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  {!schoolId && <td>{schoolName(r)}</td>}
                  <td>{r.position}</td>
                  <td>{r.registration || "—"}</td>
                  <td>
                    {r.email || "—"}
                    {r.phone && <div>{r.phone}</div>}
                  </td>
                  <td>
                    <span
                      className={
                        "tag " +
                        (personDataIssues(r).length
                            ? "warning"
                            : "live")
                      }
                    >
                      {personDataIssues(r).length
                          ? "Completar dados"
                          : "Ativo"}
                    </span>
                  </td>
                  {eventId&&<td>
                    {eventStatusLabel[eventStatuses[r.personId]] || (r.archived ? "—" : "Não inscrito neste evento")}
                  </td>}
                  <td>
                    <div className="staff-actions">
                      <button
                        className="secondary"
                        disabled={readOnly} aria-label={`Editar ${r.name}`}
                        onClick={() => open(r)}
                      >
                        <Pencil size={14} />
                        Editar
                      </button>
                      {!readOnly && onDelete && <DeleteRecordButton record={r} onDelete={onDelete} />}
                    </div>
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={schoolId && !eventId ? 6 : 7} className="table-empty">
                    Nenhum profissional encontrado. Cadastre um profissional ou
                    altere os filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {remote && <ServerPagination {...remote} />}
      {!readOnly && editing && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-title"
          >
            <button
              className="close"
              aria-label="Fechar cadastro"
              onClick={closeRecord}
            >
              <X />
            </button>
            <h2 id="staff-title">
              {editing.id ? "Editar profissional" : "Cadastrar profissional"}
            </h2>
            {eventId&&!editing.archived&&<p>Para inscrever este profissional, acesse Minhas inscrições e abra Comissão técnica do evento.</p>}
            <p>Campos com * são obrigatórios.</p>
            <form onSubmit={save}>
              {connected && <PersonPhoto photo={editing.photo} value={photoChange} onChange={setPhotoChange} disabled={busy} />}
              <label>
                Nome completo *
                <input
                  autoFocus
                  name="name"
                  required
                  maxLength={150}
                  defaultValue={editing.name || ""}
                />
              </label>
              <PersonIdentityFields person={editing} />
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
              <div className="form-row">
                <label>
                  Função *
                  <select
                    name="position"
                    required
                    value={selectedPosition ?? editing.position ?? ""}
                    onChange={(event) => setSelectedPosition(event.target.value)}
                  >
                    <option value="" disabled>
                      Selecione a função
                    </option>
                    {[...new Set([...functions, ...eventFunctions, editing.position].filter(Boolean))].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {requiresCref ? "CREF *" : "Registro profissional (opcional)"}
                  <small className="field-help">
                    Informativo, sem verificação automática.
                  </small>
                  <input
                    name="registration"
                    required={requiresCref}
                    maxLength={60}
                    defaultValue={editing.registration || ""}
                    placeholder="Ex.: CREF / UF"
                  />
                </label>
              </div>
              <div className="form-row">
                <label>
                  E-mail (opcional)
                  <input
                    name="email"
                    type="email"
                    maxLength={150}
                    defaultValue={editing.email || ""}
                  />
                </label>
                <label>
                  Telefone (opcional)
                  <input
                    name="phone"
                    type="tel"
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
                  onClick={closeRecord}
                >
                  Cancelar
                </button>
                <button className="primary" type="submit" disabled={busy}>
                  Salvar profissional
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
