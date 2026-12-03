import React, { useMemo, useState } from "react";
import { Download } from "lucide-react";
import ServerPagination from "./ServerPagination.jsx";
import { useLocalPagination } from "./data/useLocalPagination.js";
import { headers, exampleRows, parseSportsRows, planSportsImport, sportsRows } from "./eventSportsSpreadsheet.js";

export default function EventSportsTransfer({ event, onSave, saving }) {
  const [workbook, setWorkbook] = useState(null);
  const [editing, setEditing] = useState(null);
  const [issues, setIssues] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const currentRows = sportsRows(event);
  const preview = useMemo(() => {
    if (!sheet) return null;
    try { return planSportsImport(event, sheet.groups); }
    catch (failure) { return {error:failure.message}; }
  }, [event, sheet]);
  const page = useLocalPagination(preview?.preview || []);
  const issuePage = useLocalPagination(issues);
  const disabled = working || saving;

  const currentIssue = issues.find(issue=>issue.line===editing?.line);
  const primaryFields = currentIssue?.field === "Vagas por escola e mínimo da prova"
    ? ["Vagas por escola","Mínimo da prova"]
    : headers.includes(currentIssue?.field) ? [currentIssue.field] : headers;

  function correctionField(label) {
    const index = headers.indexOf(label);
    return <label key={label}>{label}
      <input value={editing.values[index]} onChange={event=>{
        const value = event.target.value;
        setEditing(current=>({...current,values:current.values.map((previous,i)=>i===index ? value : previous)}));
      }}/>
    </label>;
  }

  async function download(rows, name, headings = headers) {
    setWorking(true);
    setError("");
    try {
      const { createReportXlsx } = await import("./reports/exportXlsx.js");
      const columns = headings.map((label,key)=>({label,key}));
      const blob = await createReportXlsx({columns, rows:rows.map(cells=>({cells}))});
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch {
      setError("Não foi possível gerar a planilha.");
    } finally {
      setWorking(false);
    }
  }

  function validateWorkbook(next) {
    setWorkbook(next);
    setSheet(null);
    setIssues([]);
    setError("");
    try {
      setSheet({name:next.name, groups:parseSportsRows(next.rows)});
      page.pagination.onPage(0);
      return [];
    } catch (failure) {
      if (failure.issues) {
        setIssues(failure.issues);
        return failure.issues;
      }
      setError(failure.message);
      return null;
    }
  }

  function applyCorrection(event) {
    event.preventDefault();
    const rows = [...workbook.rows];
    rows[editing.line - 1] = editing.values.map(value=>value.trim());
    setMessage("");
    const remaining = validateWorkbook({...workbook, rows});
    if (remaining?.some(issue=>issue.line===editing.line)) return;
    setEditing(null);
    if (remaining) setMessage(`Linha ${editing.line} corrigida.`);
  }

  async function read(file) {
    setWorkbook(null);
    setEditing(null);
    setSheet(null);
    setIssues([]);
    issuePage.pagination.onPage(0);
    setError("");
    setMessage("");
    page.pagination.onPage(0);
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
      setError("Escolha uma planilha Excel (.xlsx) de até 2 MB.");
      return;
    }
    setWorking(true);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const rows = await readSheet(file, 1);
      validateWorkbook({name:file.name,rows});
    } catch {
      setError("Não foi possível ler a planilha. Use o modelo Excel.");
    } finally {
      setWorking(false);
    }
  }

  async function confirm() {
    setWorking(true);
    setError("");
    try {
      if (!await onSave(preview.event)) {
        setError("A importação não foi confirmada. Confira o aviso do evento antes de tentar novamente.");
        return;
      }
      setSheet(null);
      setMessage("Modalidades, categorias e provas adicionadas ao evento.");
    } catch {
      setError("Não foi possível confirmar a importação.");
    } finally {
      setWorking(false);
    }
  }

  return <section aria-label="Importar e exportar modalidades">
    <h2>Planilha de modalidades</h2>
    <div className="staff-actions">
      <button type="button" className="secondary" disabled={disabled}
        onClick={()=>download(exampleRows,"modelo-modalidades.xlsx")}><Download size={16}/> Baixar modelo Excel</button>
      <button type="button" className="secondary" disabled={disabled || !currentRows.length}
        onClick={()=>download(currentRows,"modalidades-do-evento.xlsx")}><Download size={16}/> Exportar modalidades</button>
    </div>
    <p>Substitua os exemplos do modelo pelos seus dados. Use uma linha por prova e repita os dados da categoria. Se não houver prova, deixe as colunas de prova em branco. Use Misto para permitir atletas dos dois sexos na categoria ou na prova.</p>
    <label>Importar planilha Excel
      <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        disabled={disabled} onChange={e=>{const file=e.target.files[0];e.target.value="";read(file);}}/>
    </label>
    {(error || preview?.error) && <p className="school-error" role="alert">{error || preview.error}</p>}
    {!!issues.length && <section aria-label="Problemas na planilha">
      <h3 role="alert">{issues.length} {issues.length === 1 ? "linha precisa" : "linhas precisam"} de revisão</h3>
      <p>Clique em Corrigir para editar uma linha e validar a planilha novamente.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Linha</th><th>Coluna</th><th>Valor encontrado</th><th>Como corrigir</th><th>Ação</th></tr></thead>
        <tbody>{issuePage.rows.map(issue=><tr key={issue.line}>
          <td>{issue.line}</td><td>{issue.field || "Confira a linha"}</td>
          <td>{issue.found || "—"}</td><td>{issue.message}</td>
          <td><button type="button" className="secondary" disabled={disabled}
            aria-label={`Corrigir linha ${issue.line}`} onClick={()=>{
              setEditing({line:issue.line,values:headers.map((_,index)=>String(workbook.rows[issue.line - 1][index] ?? ""))});
            }}>Corrigir</button></td>
        </tr>)}</tbody>
      </table></div>
      {issues.length > 10 && <ServerPagination {...issuePage.pagination}/>}
      <button type="button" className="secondary" disabled={disabled} onClick={()=>download(
        issues.map(issue=>[issue.line,issue.field,issue.found,issue.message]),"erros-da-importacao.xlsx",
        ["Linha","Coluna","Valor encontrado","Como corrigir"],
      )}>Baixar erros em Excel</button>
    </section>}
    {editing && <div className="modal-backdrop">
      <div className="modal sports-correction-dialog" role="dialog" aria-modal="true" aria-labelledby="sports-correction-title">
        <h2 id="sports-correction-title">Corrigir linha {editing.line}</h2>
        <p>{[editing.values[0],editing.values[3],editing.values[11]].filter(Boolean).join(" · ")}</p>
        <p className="info-box" role="status">{currentIssue?.field && <strong>{currentIssue.field} · </strong>}{currentIssue?.message}</p>
        <form onSubmit={applyCorrection}>
          <div className="sports-correction-fields">{primaryFields.map(correctionField)}</div>
          {primaryFields.length < headers.length && <details>
            <summary>Outros campos da linha</summary>
            <div className="sports-correction-fields">
              {headers.filter(label=>!primaryFields.includes(label)).map(correctionField)}
            </div>
          </details>}
          <div className="school-form-footer">
            <button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancelar</button>
            <button type="submit" className="primary">Aplicar e validar</button>
          </div>
        </form>
      </div>
    </div>}
    {message && <p role="status" className="school-success">{message}</p>}
    {preview?.changes && <>
      <h3>Prévia da importação</h3>
      <p>{sheet.name} · {preview.changes.modalities} modalidades, {preview.changes.categories} categorias e {preview.changes.proofs} provas a adicionar.</p>
      <p className="form-note">Os registros existentes são preservados. A planilha adiciona apenas itens novos.</p>
      {preview.preview.length ? <>
        <div className="table-scroll"><table aria-label="Itens a adicionar">
          <thead><tr><th>Modalidade</th><th>Categoria</th><th>Prova</th></tr></thead>
          <tbody>{page.rows.map((row,index)=><tr key={index}>{row.map((value,column)=><td key={column}>{value}</td>)}</tr>)}</tbody>
        </table></div>
        {preview.preview.length > 10 && <ServerPagination {...page.pagination} loading={working}/>}
        <div className="school-form-footer">
          <button type="button" className="secondary" disabled={disabled} onClick={()=>setSheet(null)}>Descartar prévia</button>
          <button type="button" className="primary" disabled={disabled} onClick={confirm}>Confirmar importação</button>
        </div>
      </> : <p>Todos os itens da planilha já estão cadastrados.</p>}
    </>}
  </section>;
}
