import { isMixedProof, sameAgeDivision, withoutMixedSuffix } from "./mixedProofs.js";
import SchoolStaffEnrollments from "./SchoolStaffEnrollments.jsx";
import EventAthleteForm from "./EventAthleteForm.jsx";
import RegistrationReview from "./RegistrationReview.jsx";
import ServerPagination from "./ServerPagination.jsx";
import SchoolRegistrationGroups from "./SchoolRegistrationGroups.jsx";
import { useServerFilters } from "./data/useServerFilters.js";
import React, { useEffect, useState, useRef } from "react";
import { X, Plus, ClipboardList, FileDown } from "lucide-react";
import {
  registrationStatusLabel,
  issueMessages,
} from "./data/peopleMapping.js";
import { readableError } from "./data/client.js";
export function RegistrationEditor({
  event,
  school,
  registration,
  data,
  api,
  onSaved,
  onClose,
  schoolWorkflow = false,
  initialModality,
  initialCategory,
  onExistingRegistration,
}) {
  const [savedRegistration,setSavedRegistration]=useState(registration ? {id:registration.id,revision:registration.revision} : null);
  const completionRequest=useRef(null),schoolIssues=useRef(null);
  const currentId=savedRegistration?.id;
  const [opening,setOpening]=useState(null);
  const [step,setStep]=useState(registration ? 1 : 0);
  const [previewClean,setPreviewClean]=useState(false);
  const stepHeading=useRef(null);
  function moveToStep(next) {
    setPreviewClean(false);
    setStep(next);
    requestAnimationFrame(()=>stepHeading.current?.focus());
  }
  const newSchoolEntry = schoolWorkflow && !registration;
  const fixedModality = newSchoolEntry && initialModality?.enabled !== false ? initialModality : undefined;
  const fixedCategory = fixedModality && initialCategory?.modalityId === fixedModality.id && initialCategory.enabled !== false
    ? initialCategory : undefined;
  const [selectedModalityId,setSelectedModalityId] = useState(fixedModality?.id || "");
  const [baseCategoryId, setCategoryId] = useState(registration?.category_id || fixedCategory?.id || ""),
    [proofId, setProofId] = useState(registration?.proof_id || ""),
    [slots, setSlots] = useState(() =>
      Object.fromEntries(
        data.allocations
          .filter((a) => a.registration_id === registration?.id)
          .map((a) => [a.slot_number, a.participation_id]),
      ),
    ),
    [staff, setStaff] = useState(() =>
      Object.fromEntries(
        data.registrationStaff
          .filter((a) => a.registration_id === registration?.id)
          .map((a) => [a.person_id, a.staff_role_id]),
      ),
    ),
    [eligible, setEligible] = useState([]),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [issues, setIssues] = useState([]);
  useEffect(()=>{
    if(schoolWorkflow && (issues.length || error))requestAnimationFrame(()=>{schoolIssues.current?.scrollIntoView({block:'center',behavior:'auto'});schoolIssues.current?.focus({preventScroll:true});});
  },[schoolWorkflow,issues,error]);
  const baseCategory = event.categories.find(c => c.id === baseCategoryId);
  const selectableCategories = event.categories.filter(item => item.enabled !== false || item.id === baseCategoryId);
  const proofChoices = (baseCategory?.proofs || []).map(proof => ({ proof, category: baseCategory }));
  if (newSchoolEntry && baseCategory?.gender && proofChoices.length) {
    for (const sibling of selectableCategories.filter(c => !c.gender && sameAgeDivision(c, baseCategory))) {
      proofChoices.push(...(sibling.proofs || []).filter(p => p.enabled !== false && isMixedProof(sibling, p))
        .map(proof => ({ proof, category: sibling })));
    }
  }
  const selectedProof = proofChoices.find(({ proof }) => proof.id === proofId);
  const category = selectedProof?.category || baseCategory;
  const categoryId = category?.id || "";
  const proof = selectedProof?.proof;
  const mixed = isMixedProof(category, proof);
  const selectableModalities = (event.modalities || []).filter(item =>
    item.enabled !== false && selectableCategories.some(category => category.modalityId === item.id));
  const selectedModality = fixedModality || selectableModalities.find(item=>item.id===selectedModalityId);
  function chooseCategory(id) {
    setOpening(null);
    setCategoryId(id);
    setProofId("");
    setSlots({});
    setIssues([]);
  }
  const capacity = proof ? proof.slotsPerSchool : category?.max || 1;
  const n = Number.isInteger(capacity) ? Math.min(capacity, 1000) : 0;
  const other = data.allocations.filter(
    (a) =>
      a.active &&
      a.event_id === event.id &&
      a.school_id === school.id &&
      a.proof_id === proofId &&
      a.registration_id !== currentId,
  );
  const professionals = data.staff.filter(
    (p) =>
      p.schoolId === school.id &&
      !p.archived &&
      event.staffFunctions.includes(p.position),
  );
  useEffect(() => {
    const controller=new AbortController();
    setError("");
    setEligible([]);
    setOpening(null);
    if (!categoryId || (proofChoices.length && !proofId)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    async function loadOptions() {
      if (newSchoolEntry && !currentId) {
        const result=await api.registrationOpenings(event.id,school.id,categoryId,proofId,controller.signal);
        if (controller.signal.aborted) return;
        setOpening(result);
        if (result.blocked) return;
      }
      const rows=await api.eligible(event.id,school.id,categoryId,proofId,currentId);
      if(!controller.signal.aborted)setEligible(rows);
    }
    loadOptions().catch(error=>{
      if(!controller.signal.aborted)setError(readableError(error));
    }).finally(()=>{
      if(!controller.signal.aborted)setLoading(false);
    });
    return ()=>controller.abort();
  }, [api,event.id,school.id,categoryId,proofId,currentId,newSchoolEntry,proofChoices.length]);
  const checkingOpening = newSchoolEntry && !currentId && !opening;
  const cannotSave = !categoryId || (proofChoices.length > 0 && !proofId) || loading || checkingOpening || opening?.blocked;
  const selectedAthletes = Object.values(slots).filter(Boolean);
  const stepNames = ["Modalidade e categoria", "Atletas", "Revisão"];
  const stepHelp = [
    "Escolha a modalidade, a categoria e a prova, quando houver.",
    "Selecione quem vai participar. Se um nome não aparecer, confira o cadastro do atleta neste evento.",
    "Confira os dados abaixo. Ao concluir, o sistema verifica as pendências e envia a inscrição à Secretaria.",
  ];
  const input = () => ({
    p_event_id: event.id,
    p_school_id: school.id,
    p_category_id: categoryId,
    p_proof_id: proofId || null,
    p_athletes: Object.entries(slots)
      .filter(([, id]) => id)
      .map(([slot, id]) => ({
        participation_id: id,
        slot_number: Number(slot),
      })),
    p_staff: Object.entries(staff)
      .filter(([, role]) => role)
      .map(([person_id, staff_role_id]) => ({ person_id, staff_role_id })),
    p_registration_id: currentId || null,
    p_expected_revision: savedRegistration?.revision || null,
  });
  async function submit(e) {
    e.preventDefault();
    if (busy || cannotSave) return;
    const action = e.nativeEvent.submitter?.value;
    if (schoolWorkflow && action !== "draft" && (step !== 2 || action !== "complete")) return;
    setBusy(true);setError("");setPreviewClean(false);if(schoolWorkflow)setIssues([]);
    const complete=schoolWorkflow && e.nativeEvent.submitter?.value!=='draft';
    const payload=input(),signature=JSON.stringify(payload);
    if(complete && completionRequest.current?.signature!==signature)completionRequest.current={signature,id:crypto.randomUUID()};
    try {
      const result=complete ? await api.completeRegistration(payload,completionRequest.current.id) : await api.saveRegistration(payload);
      completionRequest.current=null;
      setSavedRegistration({id:result.id,revision:result.revision});
      setIssues(result.issues || []);
      if(result.submission_error)setError(result.submission_error);
      await onSaved(result);
      if(!complete || result.submitted)onClose();
    } catch(error) {setError(readableError(error));}
    finally {setBusy(false);}
  }

  return (
    <div className="modal-backdrop">
      <div
        className="modal athlete-event-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Inscrição no evento"
      >
        <button
          className="close"
          aria-label="Fechar inscrição"
          disabled={busy}
          onClick={onClose}
        >
          <X />
        </button>
        <h2>{newSchoolEntry ? ["Nova inscrição",selectedModality?.name,fixedCategory?.name].filter(Boolean).join(" · ") : `Inscrição · ${event.name}`}</h2>
        <p>
          {school.name} ·{" "}
          {currentId ? "Continuar inscrição" : "Novo rascunho"}
        </p>
        {schoolWorkflow && <>
          <ol className="registration-steps" aria-label="Etapas da inscrição">
            {stepNames.map((name,index)=><li key={name} aria-current={index===step ? "step" : undefined}
              className={index<step ? "completed" : undefined}><span aria-hidden="true">{index+1}</span>{name}</li>)}
          </ol>
          <h3 ref={stepHeading} tabIndex={-1}>{stepNames[step]}</h3>
          <p className="form-note">{stepHelp[step]}</p>
        </>}
        {schoolWorkflow && (issues.length>0 || error) && <div className="participation-issues" role="alert" tabIndex={-1} ref={schoolIssues}><strong>{issues.length ? "A inscrição ainda não foi enviada" : "Não foi possível confirmar a conclusão"}</strong>{issues.length>0 && <ul>{issueMessages(issues,event).map(message=><li key={message}>{message}</li>)}</ul>}{error&&<p>{error}</p>}<p>{issues.length ? "Os dados preenchidos foram mantidos. Resolva as pendências antes de concluir." : "Os dados preenchidos continuam na tela. Tente novamente; a operação evita inscrições duplicadas."}</p></div>}
        <form onSubmit={submit}>
          <fieldset className="form-fields" disabled={busy}>
            <div className="registration-step-fields" hidden={schoolWorkflow && step !== 0}>
            {newSchoolEntry && !fixedModality && <label>
              Modalidade *
              <select aria-label="Modalidade *" required value={selectedModalityId} disabled={!!currentId} onChange={e=>{
                setSelectedModalityId(e.target.value);
                chooseCategory("");
              }}>
                <option value="">Selecione a modalidade</option>
                {selectableModalities.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>}
            {!fixedCategory && (!newSchoolEntry || selectedModality) && <label>
              {newSchoolEntry ? "Categoria *" : "Modalidade e categoria *"}
              <select aria-label={newSchoolEntry ? "Categoria *" : "Modalidade e categoria *"} required value={baseCategoryId} disabled={!!currentId} onChange={e=>chooseCategory(e.target.value)}>
                <option value="">Selecione</option>
                {selectableCategories.filter(item=>!newSchoolEntry||item.modalityId===selectedModality?.id).filter(item =>
                  !newSchoolEntry || item.gender || !item.proofs?.length ||
                  !item.proofs.every(p => isMixedProof(item, p)) ||
                  !selectableCategories.some(other => other.gender && other.proofs?.length && sameAgeDivision(item, other))
                ).map(item=>(
                  <option key={item.id} value={item.id}>{newSchoolEntry ? withoutMixedSuffix(item.name) + (!item.gender && item.proofs?.some(p => isMixedProof(item, p)) ? " · Provas mistas" : "") : `${item.modality} · ${item.name}`}</option>
                ))}
              </select>
            </label>}
            {proofChoices.length > 0 && (
              <label>
                Prova *
                <select
                  aria-label="Prova *"
                  required
                  value={proofId}
                  disabled={!!currentId}
                  onChange={(e) => {
                    setOpening(null);
                    setProofId(e.target.value);
                    setSlots({});
                    setIssues([]);
                  }}
                >
                  <option value="">Selecione</option>
                  {proofChoices
                    .filter(({ proof }) => proof.enabled !== false || proof.id === proofId)
                    .map(({ proof: p, category: c }) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.type}{isMixedProof(c, p) ? " · Mista" : ""}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {opening?.blocked && <div className="participation-issues">
              <strong>{opening.registrations.length ? "O limite de inscrições foi atingido." : "Esta categoria ou prova está sem vagas para novas inscrições."}</strong>
              {!!opening.registrations.length && <div className="staff-actions">
                {opening.registrations.map(item=><button key={item.id} type="button" className="secondary"
                  onClick={()=>onExistingRegistration(item)}>
                  {item.status==="draft" ? "Continuar rascunho" : "Ver inscrição"}
                  {opening.registrations.length > 1 && ` · ${new Date(item.created_at).toLocaleString("pt-BR",{timeZone:"America/Manaus"})}`}
                </button>)}
              </div>}
            </div>}
            {schoolWorkflow && category && (fixedCategory || currentId) && <p>
              <strong>{category.modality} · {category.name}</strong>{proof && ` · ${proof.name}`}
            </p>}
            </div>
            <div className="registration-step-fields" hidden={schoolWorkflow && step !== 1}>
            {category && (!proofChoices.length || proofId) && !checkingOpening && !opening?.blocked && (
              <>
                {!schoolWorkflow && <h3>Atletas da escola</h3>}
                {loading && <p role="status">Consultando atletas elegíveis…</p>}
                {mixed && <p className="form-note">Prova mista. Atletas do feminino e do masculino podem participar.
                  {proof.minFemale != null && ` Feminino: mínimo de ${proof.minFemale}.`}
                  {proof.minMale != null && ` Masculino: mínimo de ${proof.minMale}.`}
                </p>}
                {!n && (
                  <p className="school-error">
                    A secretaria precisa configurar as vagas da prova antes de
                    preencher as inscrições.
                  </p>
                )}
                {n > 0 && (
                  <p className="form-note">
                    {proof
                      ? `${n} vagas por escola nesta prova.`
                      : `Máximo de ${n} atletas nesta categoria.`}{" "}
                    {proof?.type === "Revezamento"
                      ? "O mínimo do revezamento é verificado separadamente."
                      : category.type === "Individual"
                        ? "Cada inscrição individual recebe um atleta; as demais posições podem ficar em outras inscrições."
                        : ""}
                  </p>
                )}
                {Array.from({ length: n }, (_, i) => i + 1).map((number) => {
                  const occupied = other.find((a) => a.slot_number === number);
                  const existing = slots[number];
                  const options = eligible.filter(
                    (a) =>
                      !Object.entries(slots).some(
                        ([s, id]) =>
                          Number(s) !== number && id === a.participation_id,
                      ),
                  );
                  const old =
                    existing &&
                    !options.some((a) => a.participation_id === existing);
                  return (
                    <label key={number}>
                      Atleta {number}
                      {occupied ? (
                        <input
                          disabled
                          value={
                            data.athletes.find(
                              (a) => a.personId === occupied.person_id,
                            )?.name || "Vaga selecionada em outra inscrição"
                          }
                        />
                      ) : (
                        <select
                          aria-label={`Atleta ${number}`}
                          disabled={loading}
                          value={existing || ""}
                          onChange={(e) =>
                            setSlots({ ...slots, [number]: e.target.value })
                          }
                        >
                          <option value="">Vaga não preenchida</option>
                          {old && (
                            <option value={existing}>
                              {data.athletes.find(
                                (a) =>
                                  a.eventProfiles[event.id]?.participationId ===
                                  existing,
                              )?.name ||
                                "Atleta indisponível — revise o cadastro"}
                            </option>
                          )}
                          {options.map((a) => (
                            <option
                              key={a.participation_id}
                              value={a.participation_id}
                            >
                              {a.full_name}{mixed && a.gender ? ` · ${a.gender}` : ""}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                  );
                })}
                {!loading && !eligible.length && (
                  <p className="info-box">
                    Nenhum atleta elegível disponível. Confira o cadastro
                    completo no evento, nascimento, sexo, documentos e regras.
                  </p>
                )}

                {(!schoolWorkflow||data.registrationStaff.some(item=>item.registration_id===registration?.id))&&<>
                <h3>Comissão técnica</h3>
                <p className="form-note">Marque os profissionais que vão acompanhar esta inscrição.</p>
                {professionals.length > 0 && <p className="form-note" role="status">
                  {Object.values(staff).some(Boolean)
                    ? `${Object.values(staff).filter(Boolean).length} profissional(is) selecionado(s)`
                    : "Nenhum profissional selecionado."}
                </p>}
                {professionals.map((p) => (
                  <label key={p.id} className="checkbox">
                    <input
                      type="checkbox"
                      checked={!!staff[p.personId]}
                      onChange={(e) =>
                        setStaff({
                          ...staff,
                          [p.personId]: e.target.checked
                            ? event._staffRoles.find(
                                (r) => r.name === p.position && r.enabled,
                              )?.id || ""
                            : "",
                        })
                      }
                    />
                    {p.name} · {p.position}
                  </label>
                ))}
                {Object.keys(staff)
                  .filter(
                    (id) =>
                      staff[id] &&
                      !professionals.some((p) => p.personId === id),
                  )
                  .map((id) => (
                    <label key={id} className="checkbox">
                      <input
                        type="checkbox"
                        checked
                        onChange={() => setStaff({ ...staff, [id]: "" })}
                      />
                      Profissional indisponível — remover seleção
                    </label>
                  ))}
                {!professionals.length && (
                  <p className="form-note">
                    Para selecionar um profissional, cadastre-o em Comissão técnica da escola com uma função habilitada no evento.
                  </p>
                )}
                </>}
              </>
            )}
            </div>
            {schoolWorkflow && step === 2 && <div className="registration-review-summary">
              <dl className="review-data">
                <div><dt>Evento</dt><dd>{event.name}</dd></div>
                <div><dt>Modalidade e categoria</dt><dd>{category?.modality} · {category?.name}</dd></div>
                {proof && <div><dt>Prova</dt><dd>{proof.name}</dd></div>}
              </dl>
              <strong>{selectedAthletes.length === 1 ? "1 atleta selecionado" : `${selectedAthletes.length} atletas selecionados`}</strong>
              <ul>{selectedAthletes.map(id=><li key={id}>{
                eligible.find(athlete=>athlete.participation_id===id)?.full_name ||
                data.athletes.find(athlete=>athlete.eventProfiles?.[event.id]?.participationId===id)?.name ||
                "Cadastro indisponível. Volte e confira a seleção."
              }</li>)}</ul>
              {previewClean && <p className="school-success" role="status">Nenhuma pendência encontrada. Você pode concluir a inscrição.</p>}
              <p className="form-note">A comissão técnica é inscrita em Minhas inscrições → Comissão técnica do evento.</p>
            </div>}
            {!schoolWorkflow && issues.length > 0 && (
              <div className="participation-issues">
                <strong>{schoolWorkflow ? "Pendências para concluir a inscrição" : "Pendências da prévia"}</strong>
                <ul>
                  {issueMessages(issues, event).map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            )}
            {!schoolWorkflow && error && (
              <p className="school-error" role="alert">
                {error}
              </p>
            )}
            {!schoolWorkflow && <p className="form-note">Salvar rascunho preserva pendências para correção. Enviar para análise exige resolver todas as pendências.</p>}
            {schoolWorkflow && !cannotSave && <p className="form-note">Use Salvar rascunho para continuar depois. O rascunho fica na escola até você concluir a inscrição.</p>}
            <div className="school-form-footer">
              {schoolWorkflow && step > 0 && <button type="button" className="secondary" onClick={()=>moveToStep(step-1)}>Voltar</button>}
              {schoolWorkflow && step < 2 && <button type="button" className="primary"
                disabled={cannotSave || (step === 1 && !selectedAthletes.length)} onClick={()=>moveToStep(step+1)}>
                {step === 0 ? "Escolher atletas" : "Revisar inscrição"}
              </button>}
              {(!schoolWorkflow || step === 2) && <button
                type="button"
                className="secondary"
                disabled={cannotSave}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  setPreviewClean(false);
                  try {
                    const result = await api.preview(input());
                    setIssues(result.issues);
                    setPreviewClean(schoolWorkflow && !result.issues.length);
                  } catch (error) {
                    setError(readableError(error));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Verificar pendências
              </button>}
              {schoolWorkflow && step === 2 && <button className="primary" type="submit" value="complete" disabled={cannotSave}>{registration?.status==='correction_requested' ? "Salvar correções e reenviar" : "Concluir inscrição"}</button>}
              <button
                className={schoolWorkflow ? "secondary" : "primary"}
                type="submit"
                value="draft"
                disabled={cannotSave}
              >
                {schoolWorkflow ? "Salvar rascunho" : "Salvar rascunho no banco"}
              </button>

            </div>
          </fieldset>
        </form>
      </div>
    </div>
  );
}
export default function ConnectedRegistrations({
  remote,
  events,
  schools,
  data,
  api,
  tenant,
  school,
  event,
  manager,
  onChanged,
  onSaveAthlete,
  routeAction,
  routeRegistrationId,
  onRoute,
}) {
  const [query, setQuery] = useState(remote?.filters.query || ""),
    [status, setStatus] = useState(remote?.filters.status || (manager ? "submitted" : "all")),
    [eventFilter, setEventFilter] = useState(remote?.filters.eventId || ""),
    [schoolFilter, setSchoolFilter] = useState(remote?.filters.schoolId || ""),
    [editing, setEditing] = useState(null),
    [starting, setStarting] = useState(false),
    [decision, setDecision] = useState(null),
    [correcting, setCorrecting] = useState(null),
    [history, setHistory] = useState(null),
    [reviewNotes, setReviewNotes] = useState({}),
    [warnings, setWarnings] = useState(null),
    [successMessage,setSuccessMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [rosterId,setRosterId] = useState(null);
  const rosterDialog = useRef(null);
  const pdfRequest = useRef(null);
  const [pdfModality,setPdfModality] = useState("");
  const [modalityId,setModalityId] = useState(""),[categoryId,setCategoryId] = useState("");
  const [generatingPdf,setGeneratingPdf] = useState(false), [pdfError,setPdfError] = useState("");
  useEffect(() => () => pdfRequest.current?.abort(), []);
  async function downloadRegistrationsPdf() {
    if (!school || !event || pdfRequest.current) return;
    const controller = new AbortController();
    pdfRequest.current = controller;
    setGeneratingPdf(true);setPdfError("");
    try {
      const {createSchoolRegistrationsPdf} = await import("./reports/schoolRegistrations.js");
      const pdf = await createSchoolRegistrationsPdf({api,tenant,school,event,status,query,modalityId:pdfModality,signal:controller.signal});
      controller.signal.throwIfAborted();
      if (pdf) pdf.save("siep-inscricoes-da-escola.pdf");
      else setPdfError("Nenhuma inscrição enviada, em correção ou aprovada corresponde aos filtros selecionados.");
    } catch (error) {
      if (!controller.signal.aborted) setPdfError(readableError(error));
    } finally {
      pdfRequest.current = null;
      if (!controller.signal.aborted) setGeneratingPdf(false);
    }
  }
  useEffect(() => {
    if (!onRoute) return;
    let active = true;
    const controller=new AbortController();
    setError("");
    setBusy(false);
    setStarting(routeAction === "newRegistration");
    setEditing(
      routeAction === "editRegistration"
        ? data.registrations.find((r) => r.id === routeRegistrationId)
        : null,
    );
    setHistory(null);
    if (routeAction === "registrationHistory") {
      const r = data.registrations.find((r) => r.id === routeRegistrationId);
      if (r) {
        setBusy(true);
        api
          .history(tenant, r.id, controller.signal)
          .then((result) => {
            if (active) setHistory({ r, ...result });
          })
          .catch((error) => {
            if (active) setError(readableError(error));
          })
          .finally(() => {
            if (active) setBusy(false);
          });
      }
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [routeAction, routeRegistrationId, data.registrations]);
  useEffect(() => {setCorrecting(null);if(routeAction)setSuccessMessage("");}, [routeAction,routeRegistrationId]);
  const closeRoute = () => {
    setCorrecting(null);
    setEditing(null);
    setStarting(false);
    setHistory(null);
    onRoute?.(null);
  };
  const readOnly = !manager && event?.status === "Encerrado";
  const schoolList = !!school && !!event && !manager;
  const modality = schoolList ? event.modalities.find(item=>item.id===modalityId) : null;
  const selectedCategory = modality ? event.categories.find(item=>item.id===categoryId) : null;
  const schoolPending = remote?.summary?.schoolPending;
  const showGroups = schoolList && (modality ? modality.classification !== "Coletiva" && !selectedCategory : !schoolPending || status === "all");
  const scopeLoading = !!(schoolList && remote && (remote.loading || status !== (remote.filters.status || "all") ||
    modalityId !== (remote.filters.modalityId || "") || categoryId !== (remote.filters.categoryId || "")));
  useServerFilters(remote, {
    query,status,eventId:eventFilter,schoolId:schoolFilter,
    ...(schoolList && modalityId ? {modalityId} : {}),
    ...(schoolList && categoryId ? {categoryId} : {}),
  });
  const visibleRegistrations = schoolList ? data.registrations.filter(r=>r.status !== "cancelled") : data.registrations;
  const rows = remote ? visibleRegistrations : visibleRegistrations.filter(
    (r) =>
      (!school || r.school_id === school.id) &&
      (!event || r.event_id === event.id) &&
      (!eventFilter || r.event_id === eventFilter) &&
      (!schoolFilter || r.school_id === schoolFilter) &&
      (status === "all" || r.status === status) &&
      [
        events.find((e) => e.id === r.event_id)?.name,
        schools.find((s) => s.id === r.school_id)?.name,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const groups = remote?.summary?.registrationGroups || [];
  const groupTotal = groups.filter(group=>!modality||group.modality_id===modality.id).reduce((sum,group)=>sum+group.total,0);
  const visibleTotal = showGroups ? groupTotal : remote?.total ?? rows.length;
  const ev = (r) => events.find((e) => e.id === r.event_id),
    sc = (r) => schools.find((s) => s.id === r.school_id);
  const rosterRegistration = schoolList && !scopeLoading && !routeAction ? rows.find(row=>row.id===rosterId) : undefined;
  const rosterRegistrationId = rosterRegistration?.id;
  useEffect(()=>{
    if (rosterRegistrationId) rosterDialog.current.showModal();
  },[rosterRegistrationId]);
  const rosterEvent = rosterRegistration && ev(rosterRegistration);
  const rosterCategory = rosterEvent?.categories.find(category=>category.id===rosterRegistration.category_id);
  const rosterProof = rosterCategory?.proofs.find(proof=>proof.id===rosterRegistration.proof_id);
  const rosterDeadline = rosterRegistration?.correction_deadline || rosterEvent?.correctionDeadline;
  const canEditRoster = !readOnly && (rosterRegistration?.status === "draft" ||
    (rosterRegistration?.status === "correction_requested" && (!rosterDeadline || Date.parse(rosterDeadline) >= Date.now())));
  const rosterAthletes = rosterRegistration && data.allocations
    .filter(allocation=>allocation.registration_id===rosterRegistrationId && allocation.active!==false)
    .sort((a,b)=>a.slot_number-b.slot_number);
  function closeRoster() {
    rosterDialog.current?.close();
    setRosterId(null);
  }

  async function openReview(r) {
    if (onRoute) { onRoute({id:r.id,history:true}); return; }
    setBusy(true); setError("");
    try { setHistory({r,...(await api.history(tenant,r.id))}); }
    catch(error) { setError(readableError(error)); }
    finally { setBusy(false); }
  }
  const queueRows = rows.filter(r => !manager || r.status === "submitted");
  const queueIndex = history ? queueRows.findIndex(r => r.id === history.r.id) : -1;
  const currentRowIndex = history ? rows.findIndex(r => r.id === history.r.id) : -1;
  const adjacent = direction => {
    if (currentRowIndex < 0) return null;
    const candidates = direction > 0 ? rows.slice(currentRowIndex+1) : rows.slice(0,currentRowIndex).reverse();
    return candidates.find(r => !manager || r.status === "submitted");
  };
  const schoolCompletionRequest=useRef(null),correctedSave=useRef(null);
  useEffect(()=>{correctedSave.current=null;},[correcting?.athlete.id]);
  function actions(r) {
    if (readOnly) return [];
    return [
      ...(manager && ["draft", "correction_requested"].includes(r.status)
        ? [["Enviar para análise", "submitted"]]
        : []),
      ...(manager && r.status === "submitted"
        ? [
            ["Aprovar", "approved"],
            ["Solicitar correção", "correction_requested"],
            ["Indeferir", "rejected"],
          ]
        : []),
      ...(["draft", "submitted", "correction_requested"].includes(r.status) ||
      (manager && r.status === "approved")
        ? [["Cancelar inscrição", "cancelled"]]
        : []),
    ];
  }
  function registrationInput(r) {
    return {p_event_id:r.event_id,p_school_id:r.school_id,p_category_id:r.category_id,p_proof_id:r.proof_id||null,p_registration_id:r.id,p_expected_revision:r.revision,
      p_athletes:data.allocations.filter(a=>a.registration_id===r.id&&a.active!==false).map(a=>({participation_id:a.participation_id,slot_number:a.slot_number})),
      p_staff:data.registrationStaff.filter(a=>a.registration_id===r.id).map(a=>({person_id:a.person_id,staff_role_id:a.staff_role_id}))};
  }
  async function completeSchoolRegistration(r) {
    if(busy)return false;
    setBusy(true);setError('');setSuccessMessage('');setWarnings(null);
    const payload=registrationInput(r),signature=JSON.stringify(payload);
    if(schoolCompletionRequest.current?.signature!==signature)schoolCompletionRequest.current={signature,id:crypto.randomUUID()};
    try {
      const result=await api.completeRegistration(payload,schoolCompletionRequest.current.id);
      await onChanged().catch(()=>setError("A operação foi salva, mas a lista não pôde ser atualizada. Recarregue a página para conferir a situação."));
      schoolCompletionRequest.current=null;
      setWarnings(result.issues?.length||result.submission_error ? {issues:result.issues||[],message:result.submission_error,event:ev(r),registrationId:r.id} : null);
      if(result.submitted){setSuccessMessage('Inscrição enviada com sucesso. Aguarde a análise da Secretaria.');closeRoute();}
      return !!result.submitted;
    } catch(error){setError(readableError(error));throw error;}
    finally{setBusy(false);}
  }
  async function saveSchoolCorrection(entry,options) {
    const signature=JSON.stringify([
      entry,options?.complete,options?.removed,
      Object.entries(options?.files||{}).map(([id,file])=>[id,file?.name,file?.size,file?.lastModified]),
      options?.photo===null ? null : options?.photo ? [options.photo.name,options.photo.size,options.photo.lastModified] : undefined,
    ]);
    // Se o envio falhar após salvar dados/anexos, repetir não faz novo upload
    // nem tenta atualizar o cadastro com sua versão anterior.
    if(correctedSave.current!==signature){
      await onSaveAthlete(entry,options);
      correctedSave.current=signature;
    }
    if(options?.submitRegistration){
      try {await completeSchoolRegistration(correcting.registration);}
      catch(error){throw Error("Os dados foram salvos, mas não foi possível confirmar o reenvio. Tente novamente. "+readableError(error));}
    } else {
      setWarnings({issues:[],message:"Alterações salvas como rascunho. A inscrição ainda não foi reenviada.",event:correcting.event,registrationId:correcting.registration.id});
    }
    setCorrecting(null);
    return true;
  }
  const registrationFilters = <>
    {!schoolList && <label className="search">
      <input
        aria-label="Buscar inscrições"
        placeholder="Evento ou escola"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    </label>}
    {manager && !school && <select aria-label="Escola das inscrições" value={schoolFilter} onChange={e=>setSchoolFilter(e.target.value)}><option value="">Todas as escolas</option>{schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
    {!event && (
      <select
        aria-label="Evento das inscrições"
        value={eventFilter}
        onChange={(e) => setEventFilter(e.target.value)}
      >
        <option value="">Todos os eventos</option>
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
    )}
    <select
      aria-label="Situação das inscrições"
      value={status}
      onChange={(e) => {setStatus(e.target.value);setPdfError("");}}
    >
      <option value="all">Todas as situações</option>
      {Object.entries(registrationStatusLabel).filter(([key])=>!schoolList||key!=="cancelled").map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  </>;
  return (
    <section>
      {readOnly && <p className="info-box">Evento encerrado. Consulte suas inscrições e baixe o relatório em PDF.</p>}
      {successMessage && <p className="info-box" role="status">{successMessage}</p>}
      {warnings && (
        <div className="participation-issues" role="status">
          <strong>{manager ? "Rascunho salvo com pendências" : "Dados salvos. Inscrição ainda não enviada à Secretaria."}</strong>
          <ul>
            {issueMessages(warnings.issues, warnings.event).map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
          {warnings.message && <p>{warnings.message}</p>}
          <p>{manager ? "Corrija antes de enviar para análise." : "Resolva as pendências e clique em Concluir inscrição ou Salvar correções e reenviar."}</p>
        </div>
      )}
      {error && (
        <p className="school-error" role="alert">
          {error}
        </p>
      )}
      {schoolList && schoolPending && <div className="registration-queue-toolbar" role="group" aria-label="Resumo das inscrições">
        <div className="staff-actions">
          {[["draft","A concluir"],["correction_requested","A corrigir"],["submitted","Aguardando análise"]].map(([key,label])=>(
            <button key={key} type="button" className={status===key ? "primary" : "secondary"} aria-pressed={status===key}
              onClick={()=>{setStatus(status===key ? "all" : key);setModalityId("");setCategoryId("");setPdfError("");}}>
              {label} · {schoolPending[key]}
            </button>
          ))}
        </div>
      </div>}
      <div className="panel registration-compact-list">
        <div className="table-toolbar">
          <span className="record-count">{visibleTotal} {visibleTotal === 1 ? "inscrição" : "inscrições"}</span>
          <div className="school-tools">
            {manager ? <>
              <div className="staff-actions" role="group" aria-label="Fila de inscrições">
                {[["submitted","Aguardando análise"],["correction_requested","Em correção"],["all","Todas as inscrições"]].map(([value,label]) =>
                  <button key={value} type="button" className={status===value ? "primary" : "secondary"}
                    aria-pressed={status===value} onClick={()=>setStatus(value)}>{label}</button>)}
              </div>
            </> : registrationFilters}
            {school && event && !manager && !routeAction && (<>
              <select aria-label="Modalidade do PDF" value={pdfModality} disabled={generatingPdf}
                onChange={e=>{setPdfModality(e.target.value);setPdfError("");}}>
                <option value="">PDF de todas as modalidades</option>
                {event.modalities.map(modality=><option key={modality.id} value={modality.id}>{modality.name}</option>)}
              </select>
              <button type="button" className="secondary" disabled={generatingPdf}
                aria-busy={generatingPdf} aria-label="Baixar relatório em PDF" onClick={downloadRegistrationsPdf}>
                <FileDown size={16}/>
                {generatingPdf ? "Gerando PDF…" : "Baixar PDF"}
              </button>
            </>)}
            {schoolList && !routeAction && <SchoolStaffEnrollments api={api} tenant={tenant} school={school} event={event}/>}
            {school && event && !readOnly && (
              <button
                className="primary" aria-label="Nova inscrição neste evento"
                onClick={() => (onRoute ? onRoute({}) : setStarting(true))}
              >
                <Plus size={16} />
                Nova inscrição
              </button>
            )}
          </div>
        </div>
        {manager && <details className="registration-list-filters">
          <summary>Filtros{query || schoolFilter || eventFilter || !["submitted","correction_requested","all"].includes(status) ? " · ativos" : ""}</summary>
          <div className="school-tools">{registrationFilters}</div>
        </details>}
        {pdfError && <p className="school-error" role="alert">{pdfError}</p>}
        {schoolList && modality && <div className="school-registration-drill">
          <button type="button" className="secondary" onClick={()=>{
            if (selectedCategory) setCategoryId("");
            else setModalityId("");
          }}>{selectedCategory ? `Voltar para ${modality.name}` : "Voltar às modalidades"}</button>
          <h2>{[modality.name,selectedCategory?.name].filter(Boolean).join(" · ")}</h2>
        </div>}
        {showGroups ? <SchoolRegistrationGroups key={modality?.id || "modalities"} event={event} groups={groups} modality={modality}
          onModality={id=>{setModalityId(id);setCategoryId("");}} onCategory={setCategoryId} loading={scopeLoading}/>
        : scopeLoading ? <p role="status">Carregando inscrições…</p> :
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {!schoolList&&<th>Evento / escola</th>}
                <th>{selectedCategory ? "Prova" : modality ? "Categoria / prova" : "Modalidade / categoria / prova"}</th>
                <th>Atletas</th>
                <th>Situação</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const category = ev(r)?.categories.find(
                    (c) => c.id === r.category_id,
                  ),
                  proof = category?.proofs.find((p) => p.id === r.proof_id);
                const roster = data.allocations.filter(a=>a.registration_id===r.id && a.active!==false);
                return (
                  <tr key={r.id}>
                    {!schoolList&&<td>
                      <strong>{ev(r)?.name || "Evento"}</strong>
                      <div>{sc(r)?.name}</div>
                    </td>}
                    <td>
                      {!selectedCategory && [!modality && category?.modality,category?.name].filter(Boolean).join(" · ")}
                      {proof ? <div>{proof.name}{isMixedProof(category, proof) ? " · Mista" : ""}</div> : selectedCategory && "Sem prova específica"}
                    </td>
                    <td>{roster.length}</td>
                    <td>
                      <span
                        className={
                          "tag " +
                          (r.status === "approved"
                            ? "live"
                            : r.status === "correction_requested"
                              ? "warning"
                              : "draft")
                        }
                      >
                        {registrationStatusLabel[r.status]}
                      </span>
                      {!manager && r.status === "draft" && <small className="correction-list-deadline">Ainda não enviado à Secretaria</small>}
                      {r.status === "correction_requested" && r.correction_deadline && <small className="correction-list-deadline">Corrigir até {new Date(r.correction_deadline).toLocaleString("pt-BR")}</small>}
                    </td>
                    <td>
                      <div className="staff-actions">
                        {schoolList && <button type="button" className="secondary" aria-haspopup="dialog"
                          onClick={()=>setRosterId(r.id)}>Ver atletas</button>}
                        {!schoolList && !manager && ["draft", "correction_requested"].includes(
                          r.status,
                        ) && (
                          <button
                            className="secondary"
                            onClick={() =>
                              r.status === "correction_requested" ? openReview(r) : onRoute ? onRoute({ id: r.id }) : setEditing(r)
                            }
                          >
                            {r.status === "correction_requested" ? "Corrigir pendências" : "Concluir inscrição"}
                          </button>
                        )}
                        {!schoolList && <button
                          className="secondary"
                          onClick={() => openReview(r)}
                          disabled={busy}
                        >
                          {manager ? r.status === "submitted" ? "Conferir inscrição" : "Ver inscrição" : "Ver detalhes"}
                        </button>}
                        {manager && actions(r).length > 0 && <details className="registration-more"><summary>Mais ações</summary><div>{["draft","correction_requested"].includes(r.status) && <button className="secondary" onClick={() => onRoute ? onRoute({id:r.id}) : setEditing(r)}>Continuar</button>}{actions(r).map(([label,value]) => <button key={value} className="secondary" onClick={() => setDecision({r,status:value,label})}>{label}</button>)}</div></details>}
                        {!schoolList && !manager && actions(r).map(([label, value]) => (
                          <button
                            className="secondary"
                            key={value}
                            onClick={() =>
                              setDecision({ r, status: value, label })
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr>
                  <td className="table-empty" colSpan={schoolList ? 4 : 5}>
                    {manager && status === "submitted" ? "Nenhuma inscrição aguardando análise." : "Nenhuma inscrição encontrada."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>}
      </div>
      {remote && !showGroups && !scopeLoading && <ServerPagination {...remote} />}
      {rosterRegistration && <dialog ref={rosterDialog} className="modal delete-record-dialog school-roster"
        aria-labelledby="school-roster-title" onClose={()=>setRosterId(null)}>
        <button type="button" className="close" aria-label="Fechar lista de atletas" onClick={closeRoster}><X/></button>
        <h2 id="school-roster-title">Atletas da inscrição</h2>
        <p>{[rosterCategory?.modality,rosterCategory?.name,rosterProof?.name].filter(Boolean).join(" · ")}</p>
        {rosterAthletes.length ? <ul>{rosterAthletes.map(allocation=>
          <li key={allocation.id || allocation.participation_id}>{
            data.athletes.find(person=>person.personId===allocation.person_id && person.schoolId===rosterRegistration.school_id)?.name ||
            "Nome indisponível"
          }</li>)}</ul> : <p>Nenhum atleta nesta inscrição.</p>}
        {rosterRegistration.status === "approved" && <p className="form-note">Para alterar os atletas de uma inscrição aprovada, fale com a Secretaria.</p>}
        <div className="staff-actions">
          {canEditRoster && <button type="button" className="primary" onClick={()=>{
            closeRoster();
            if (onRoute) onRoute({id:rosterRegistration.id});
            else setEditing(rosterRegistration);
          }}>Alterar atletas</button>}
          <button type="button" className="secondary" disabled={busy} onClick={()=>{closeRoster();openReview(rosterRegistration);}}>
            {rosterRegistration.status === "correction_requested" ? "Ver orientações e documentos" : "Documentos e histórico"}
          </button>
          {actions(rosterRegistration).map(([label,value])=><button type="button" key={value} className="secondary"
            onClick={()=>{closeRoster();setDecision({r:rosterRegistration,status:value,label});}}>{label}</button>)}
        </div>
      </dialog>}
      {!readOnly && (starting || editing) && (
        <RegistrationEditor
          key={editing?.id || "new"}
          event={editing ? ev(editing) : event}
          school={editing ? sc(editing) : school}
          registration={editing}
          initialModality={modality || undefined}
          initialCategory={selectedCategory || undefined}
          onExistingRegistration={item=>onRoute({id:item.id,history:item.status!=="draft"})}
          data={data}
          api={api}
          schoolWorkflow={!manager}
          onClose={closeRoute}
          onSaved={async (result) => {
            await onChanged().catch(()=>setError("A operação foi salva, mas a lista não pôde ser atualizada. Recarregue a página para conferir a situação."));
            setWarnings(result?.issues?.length || result.submission_error ? {issues:result.issues || [],message:result.submission_error,event:editing ? ev(editing) : event,registrationId:result.id} : null);
            if(result.submitted)setSuccessMessage('Inscrição enviada com sucesso. Aguarde a análise da Secretaria.');
          }}
        />
      )}
      {correcting && <EventAthleteForm key={correcting.athlete.id} connected event={correcting.event} schoolId={correcting.school.id} schoolName={correcting.school.name} athlete={correcting.athlete} records={data.athletes} registrationCorrection completeLabel="Salvar correções e reenviar" focusField={correcting.documentId ? 'document:'+correcting.documentId : 'name'} correctionNotice={correcting.message || "Corrija os dados ou anexos solicitados. Use Salvar correções e reenviar para concluir ou Salvar rascunho para continuar depois."} onDocumentDownload={api.download} onClose={() => setCorrecting(null)} onSave={saveSchoolCorrection} />}
      {decision && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={decision.label}
          >
            <h2>{decision.label}</h2>
            <p>
              {ev(decision.r)?.name} · {sc(decision.r)?.name}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                setError("");
                const f = new FormData(e.currentTarget);
                const next = e.nativeEvent.submitter?.value === "next" ? adjacent(1) : null;
                try {
                  await api.transition(
                    decision.r,
                    decision.status,
                    decision.status === "approved" ? "Inscrição aprovada" : f.get("reason").trim(),
                    f.get("deadline")
                      ? new Date(f.get("deadline")).toISOString()
                      : null,
                  );
                  if (schoolList && decision.status === "cancelled" && remote?.offset) remote.onPage(0);
                  await onChanged();
                  setWarnings(null);
                  setDecision(null);
                  setReviewNotes(current => { const remaining = {...current}; delete remaining[decision.r.id]; return remaining; });
                  if (next) await openReview(next);
                } catch (error) {
                  let issues = [];
                  try {
                    issues = JSON.parse(error.details || "[]");
                  } catch {}
                  setError(
                    issues.length
                      ? issueMessages(issues, ev(decision.r)).join(" ")
                      : readableError(error),
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <fieldset className="form-fields" disabled={busy}>
                {decision.status !== "approved" && (
                  <label>
                    Justificativa *
                    <textarea
                      aria-label="Justificativa *"
                      rows={5}
                      name="reason"
                      required
                      maxLength={5000}
                      defaultValue={
                        decision.status === "submitted"
                          ? "Envio para análise"
                          : decision.reason || ""
                      }
                    />
                  </label>
                )}
                {decision.status === "correction_requested" && (
                  <label>
                    Prazo para correção *
                    <input name="deadline" type="datetime-local" required />
                  </label>
                )}
                {error && (
                  <p className="school-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="school-form-footer">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setDecision(null)}
                  >
                    Voltar
                  </button>
                  <button className="primary">Confirmar</button>
                  {manager && history && adjacent(1) && ["approved","rejected","correction_requested"].includes(decision.status) && <button className="primary" name="after" value="next">Confirmar e próxima inscrição</button>}
                </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}
      {history && (
        <div className="modal-backdrop" style={decision || correcting ? {display:"none"} : undefined}>
          <div
            className="modal athlete-event-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Análise da inscrição"
          >
            <button
              className="close"
              aria-label="Fechar histórico"
              onClick={closeRoute}
            >
              <X />
            </button>
            <h2>Análise da inscrição</h2>
            <RegistrationReview key={history.r.id} history={history} savedNotes={reviewNotes[history.r.id]} onNotesChange={notes => setReviewNotes(current => ({...current,[history.r.id]:notes}))} onCorrect={!readOnly && !manager && onSaveAthlete ? (athlete,documentId,message) => setCorrecting({athlete,documentId,message,registration:history.r,event:ev(history.r),school:sc(history.r)}) : undefined} submitting={busy} submissionError={error} submissionFeedback={warnings?.registrationId===history.r.id ? warnings : null} onResend={() => completeSchoolRegistration(history.r).catch(()=>{})} event={ev(history.r)} school={sc(history.r)} data={data} api={api} manager={manager}
              navigation={manager && (queueRows.length > 1 || remote && remote.offset+remote.limit < remote.total) && <div className="review-queue-navigation"><strong>{queueIndex >= 0 ? `Inscrição ${queueIndex+1} de ${queueRows.length} nesta página da fila` : "Inscrição fora da fila de análise"}</strong><div className="staff-actions"><button className="secondary" disabled={busy || !adjacent(-1)} onClick={() => openReview(adjacent(-1))}>Inscrição anterior</button><button className="primary" disabled={busy || !adjacent(1)} onClick={() => openReview(adjacent(1))}>Próxima inscrição</button>{remote && remote.offset+remote.limit < remote.total && <button className="secondary" onClick={() => {closeRoute();remote.onPage(remote.offset+remote.limit);}}>Próxima página da fila</button>}</div></div>}
              onContinue={readOnly ? undefined : () => { const r = history.r; closeRoute(); onRoute ? onRoute({id:r.id}) : setEditing(r); }}
              onDecision={(status,label,reason) => setDecision({r:history.r,status,label,reason})} />
          </div>
        </div>
      )}
    </section>
  );
}
