import React, { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

export default function DeleteRecordButton({ record, onDelete, title = "Excluir cadastro", description = "A exclusão é permanente. Cadastros com vínculos ou histórico são protegidos." }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onDelete(record);
      dialog.current?.close();
    } catch (failure) {
      setError(failure.message || "Não foi possível excluir o cadastro.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="secondary" aria-label={`Excluir ${record.name}`}
      onClick={() => { setError(""); dialog.current.showModal(); }}>
      <Trash2 size={14} /> Excluir
    </button>
    <dialog ref={dialog} className="modal delete-record-dialog" aria-label={title}
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <form onSubmit={confirm}>
        <h2>{title}?</h2>
        <p>{record.name}</p>
        <p>{description}</p>
        {error && <p className="school-error" role="alert">{error}</p>}
        <div className="school-form-footer">
          <button type="button" className="secondary" autoFocus disabled={busy} onClick={() => dialog.current.close()}>Cancelar</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Excluindo…" : "Confirmar exclusão"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
