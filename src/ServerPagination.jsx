import React from "react";
import { PAGE_SIZES } from "./data/pagePlan.js";

export default function ServerPagination({total=0, offset=0, limit=10, loading, onPage, onLimit}) {
  return <div className="table-pagination" role="group" aria-label="Paginação dos registros">
    <div className="pagination-summary">
      {onLimit && <label>Linhas por página
        <select aria-label="Linhas por página" value={limit} disabled={loading} onChange={event=>onLimit(Number(event.target.value))}>
          {PAGE_SIZES.map(size=><option key={size} value={size}>{size}</option>)}
        </select>
      </label>}
      <span aria-live="polite">
        {loading ? "Carregando registros…" : !total ? "0 registros" :
          `Exibindo ${Math.min(offset+1,total)} a ${Math.min(offset+limit,total)} de ${total} registros`}
      </span>
    </div>
    <div>
      <button type="button" className="secondary" disabled={loading||offset===0} onClick={()=>onPage(Math.max(0,offset-limit))}>Anterior</button>
      <span className="page-number">{Math.floor(offset/limit)+1}</span>
      <button type="button" className="secondary" disabled={loading||offset+limit>=total} onClick={()=>onPage(offset+limit)}>Próxima</button>
    </div>
  </div>;
}
