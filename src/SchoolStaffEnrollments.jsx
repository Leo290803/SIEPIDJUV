import React, { useEffect, useRef, useState } from "react";
import { Plus, Users, X } from "lucide-react";
import ServerPagination from "./ServerPagination.jsx";
import { readableError } from "./data/client.js";
import { staffReviewLabels } from "./StaffConference.jsx";

function StaffList({ api, tenant, school, event }) {
  const [withdrawing, setWithdrawing] = useState(null);
  const [selected, setSelected] = useState(null);
  const reviewHeading = useRef(null);
  const [selecting, setSelecting] = useState(false);
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const canEnroll = event.status === "Inscrições abertas";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        let next;
        if (selecting) {
          const directory = await api.load(tenant, {
            mode: "people", role: "staff", schoolId: school.id, filters: { query, status: "active" }, offset, limit: 10,
          }, controller.signal);
          const ids = directory.staff.map(row => row.personId);
          const statuses = ids.length ? await api.staffEventStatus(tenant, event.id, school.id, ids, controller.signal) : {};
          next = {
            total: directory.total,
            rows: directory.staff.map(row => ({
              id: row.personId, name: row.name, role: row.position, status: statuses[row.personId],
            })),
          };
        } else {
          const page = await api.staffPage(tenant, school.id, {
            eventId: event.id, directOnly: true,
          }, offset, controller.signal);
          next = { total: page.total, rows: page.rows.map(row => ({
            id: row.person_id, name: row.person.full_name, role: row.roles.map(role => role.name).join(", "),
            status: row.status, active: row.active, reason: row.last_reason,
          })) };
        }
        if (!controller.signal.aborted) setResult(next);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(readableError(failure));
          setResult({ rows: [], total: 0 });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, tenant, school.id, event.id, selecting, query, offset, revision]);

  useEffect(() => {
    if (selected || withdrawing) reviewHeading.current?.focus();
  }, [selected, withdrawing]);

  function choose(row) {
    setError("");
    setMessage("");
    setSelected(row);
  }

  function changeList(next) {
    setLoading(true);
    setSelecting(next);
    setQuery("");
    setOffset(0);
  }

  async function enroll(row) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.submitStaffEvent(tenant, event.id, school.id, row.id);
      setMessage(`${row.name} · ${staffReviewLabels[saved.status] || "Inscrição registrada"}`);
      setSelected(null);
      changeList(false);
      setRevision(value => value + 1);
    } catch (failure) {
      setError(readableError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.withdrawStaffEvent(tenant, event.id, school.id, withdrawing.id);
      setMessage(`${withdrawing.name} foi retirado do evento.`);
      setWithdrawing(null);
      changeList(false);
      setRevision(value => value + 1);
    } catch (failure) {
      setError(readableError(failure));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p>{event.name} · {school.name}</p>
    {message && <p role="status" className="school-success">{message}</p>}
    {error && <p role="alert" className="school-error">{error}</p>}
    {(selecting || selected) && <ol className="registration-steps" aria-label="Etapas da comissão técnica">
      <li aria-current={!selected ? "step" : undefined} className={selected ? "completed" : undefined}><span aria-hidden="true">1</span>Escolher profissional</li>
      <li aria-current={selected ? "step" : undefined}><span aria-hidden="true">2</span>Revisar e enviar</li>
    </ol>}
    {withdrawing ? <>
      <h3 ref={reviewHeading} tabIndex={-1}>Retirar profissional do evento?</h3>
      <p><strong>{withdrawing.name}</strong></p>
      <p>O cadastro do profissional será mantido. Se for inscrito novamente, passará por uma nova conferência.</p>
      <div className="school-form-footer">
        <button type="button" className="secondary" disabled={busy} onClick={() => { setWithdrawing(null); setError(""); }}>Cancelar</button>
        <button type="button" className="primary" disabled={busy} onClick={withdraw}>{busy ? "Retirando…" : "Confirmar retirada"}</button>
      </div>
    </> : selected ? <>
      <h3 ref={reviewHeading} tabIndex={-1}>Revisar inscrição</h3>
      <p>Confira os dados. A inscrição vale para o evento inteiro. A Secretaria vai conferir o cadastro após o envio.</p>
      <dl className="review-data registration-review-summary">
        <div><dt>Profissional</dt><dd>{selected.name}</dd></div>
        <div><dt>Função cadastrada</dt><dd>{selected.role || "Não informada"}</dd></div>
      </dl>
      <div className="school-form-footer">
        <button type="button" className="secondary" disabled={busy} onClick={() => { setSelected(null); setError(""); }}>Voltar</button>
        <button type="button" className="primary" disabled={busy || !canEnroll} onClick={() => enroll(selected)}>
          {busy ? "Enviando…" : "Confirmar e enviar"}
        </button>
      </div>
    </> : <>
    <div className="table-toolbar">
      <h3>{selecting ? "Profissionais cadastrados" : "Profissionais inscritos"}</h3>
      {selecting ? <button type="button" className="secondary" disabled={busy} onClick={() => changeList(false)}>Ver inscritos</button>
        : <button type="button" className="primary" disabled={!canEnroll || busy} onClick={() => changeList(true)}>
          <Plus size={16}/> Inscrever profissional
        </button>}
    </div>
    {selecting && <p className="form-note">Escolha quem vai participar. Se o nome não aparecer, confira o cadastro na aba Comissão técnica.</p>}
    {selecting && <label className="search">
      <input aria-label="Buscar profissional para inscrição" value={query} placeholder="Nome ou CPF"
        disabled={busy} onChange={event => { setLoading(true); setQuery(event.target.value); setOffset(0); }}/>
    </label>}
    {!canEnroll && <p>As inscrições deste evento estão fechadas.</p>}
    {loading ? <p role="status">Carregando profissionais…</p> : <div className="table-scroll">
      <table>
        <thead><tr><th>Profissional</th><th>Função</th><th>Situação</th><th>Ação</th></tr></thead>
        <tbody>
          {result.rows.map(row => <tr key={row.id}>
            <td>{row.name}</td><td>{row.role || "—"}</td>
            <td>{row.active === false ? "Vínculo indisponível" : staffReviewLabels[row.status] || "Ainda não inscrito"}
              {row.reason && row.status === "correction_requested" && <div>{row.reason}</div>}</td>
            <td>{canEnroll && (selecting && !row.status || !selecting && row.active && row.status === "correction_requested") &&
              <button type="button" className="secondary" disabled={busy}
                aria-label={`${row.status ? "Revisar reenvio de" : "Selecionar"} ${row.name}`} onClick={() => choose(row)}>
                {row.status ? "Revisar reenvio" : "Selecionar"}
              </button>}
              {!selecting && !["Arquivado","Encerrado"].includes(event.status) && <button type="button" className="secondary" disabled={busy}
                aria-label={`Retirar ${row.name} do evento`} onClick={() => {
                  setError("");
                  setMessage("");
                  setWithdrawing(row);
                }}>Retirar do evento</button>}
            </td>
          </tr>)}
          {!result.rows.length && <tr><td colSpan={4} className="table-empty">
            {selecting ? "Nenhum profissional encontrado. Cadastre na aba Comissão técnica." : "Nenhum profissional inscrito neste evento."}
          </td></tr>}
        </tbody>
      </table>
    </div>}
    {result.total > 10 && <ServerPagination total={result.total} offset={offset} limit={10}
      loading={loading || busy} onPage={setOffset}/>}
    </>}
  </>;
}

export default function SchoolStaffEnrollments(props) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="secondary" onClick={() => { setOpen(true); dialog.current.showModal(); }}>
      <Users size={16}/> Comissão técnica do evento
    </button>
    <dialog ref={dialog} className="modal delete-record-dialog athlete-registrations-dialog"
      aria-label="Comissão técnica do evento" onClose={() => setOpen(false)}>
      <button type="button" className="close" aria-label="Fechar comissão técnica" onClick={() => dialog.current.close()}><X/></button>
      <h2>Comissão técnica do evento</h2>
      {open && <StaffList {...props}/>}
    </dialog>
  </>;
}
