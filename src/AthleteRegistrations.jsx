import React, { useEffect, useRef, useState } from "react";
import { ClipboardList, X } from "lucide-react";
import ServerPagination from "./ServerPagination.jsx";
import { registrationStatusLabel } from "./data/peopleMapping.js";
import { readableError } from "./data/client.js";

function RegistrationList({ load, athleteId, history = false }) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    load(athleteId, history, offset, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(readableError(failure));
    });
    return () => controller.abort();
  }, [load, athleteId, history, offset]);

  if (error) return <p className="school-error" role="alert">{error}</p>;
  if (!data) return <p role="status">Carregando inscrições…</p>;
  if (!data.rows.length) return <p>{history ? "Nenhum registro no histórico." : "Nenhuma inscrição atual nesta escola."}</p>;
  return <>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={history ? "Histórico de inscrições" : "Inscrições do atleta"}>
      <table>
        <thead><tr><th>Evento</th><th>Modalidade</th><th>Categoria</th><th>Situação</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id}>
          <td><strong>{row.event_name}</strong>{row.edition && <div>{row.edition}</div>}</td>
          <td>{row.modality}{row.proof && <div>{row.proof}</div>}</td>
          <td>{[row.category, row.gender].filter(Boolean).join(" · ")}</td>
          <td>{!row.active && row.status !== "cancelled" ? "Atleta retirado" : registrationStatusLabel[row.status]}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {data.total > 10 && <ServerPagination total={data.total} offset={offset} limit={10} onPage={setOffset}/>}
  </>;
}

export default function AthleteRegistrations({ record, load }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);

  return <>
    <button type="button" className="secondary" aria-label={`Ver inscrições de ${record.name}`}
      onClick={() => { setOpen(true); dialog.current.showModal(); }}>
      <ClipboardList size={14}/> Ver inscrições
    </button>
    <dialog className="modal delete-record-dialog athlete-registrations-dialog" ref={dialog}
      aria-label="Inscrições do atleta" onClose={() => { setOpen(false); setHistory(false); }}>
      {open && <>
        <button type="button" className="close" aria-label="Fechar inscrições" onClick={() => dialog.current.close()}><X/></button>
        <h2>Inscrições do atleta</h2>
        <p>{record.name} · {record.school}</p>
        <RegistrationList load={load} athleteId={record.id}/>
        <details onToggle={event => setHistory(event.currentTarget.open)}>
          <summary>Ver histórico</summary>
          {history && <RegistrationList load={load} athleteId={record.id} history/>}
        </details>
      </>}
    </dialog>
  </>;
}
