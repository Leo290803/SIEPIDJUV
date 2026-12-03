import "./RegistrationDashboard.css";
import React, { useState } from "react";

const metrics = [
  ["total", "Inscrições enviadas"],
  ["submitted", "Aguardando análise"],
  ["correction_requested", "Em correção"],
  ["approved", "Aprovadas"],
  ["rejected", "Indeferidas"],
  ["cancelled", "Canceladas após o envio"],
];

export default function RegistrationDashboard({ events, counts, onOpen }) {
  const [selectedEvent, setSelectedEvent] = useState("all");
  const scope = events.some(event => event.id === selectedEvent) ? selectedEvent : "all";
  return (
    <section className="panel registration-dashboard" aria-labelledby="registration-dashboard-title">
      <div className="section-title">
        <h2 id="registration-dashboard-title">Acompanhamento das inscrições</h2>
        <div className="school-tools">
          <select aria-label="Evento do painel de inscrições" value={scope} onChange={event => setSelectedEvent(event.target.value)}>
            <option value="all">Todos os eventos</option>
            {events.map(event => <option key={event.id} value={event.id}>{event.name} · {event.year}</option>)}
          </select>
          <button type="button" className="secondary" onClick={onOpen}>Ver inscrições</button>
        </div>
      </div>
      <dl className="registration-dashboard-counts">
        {metrics.map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{counts ? (counts[scope]?.[key] ?? 0).toLocaleString("pt-BR") : "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
