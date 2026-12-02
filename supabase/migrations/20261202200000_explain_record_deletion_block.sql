create or replace function public.siep_delete_unused_record(p_institution_id uuid, p_kind text, p_record_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare
  link public.school_people;
  linked_event text;
begin
  if p_kind = 'school' then
    perform siep_private.require_staff(p_institution_id);
    if exists(select 1 from public.legacy_id_mappings where institution_id=p_institution_id and entity_type='schools' and target_id=p_record_id) then
      raise exception 'Esta escola tem histórico de importação e não pode ser excluída.' using errcode='23514';
    end if;
    delete from public.schools where institution_id=p_institution_id and id=p_record_id;
    return;
  end if;

  if p_kind is null or p_kind not in ('athlete','staff') then
    raise exception 'Tipo de cadastro inválido.' using errcode='22023';
  end if;

  select * into link from public.school_people
  where institution_id=p_institution_id and id=p_record_id and role=p_kind
  for update;
  if not found or not siep_private.can_school(p_institution_id,link.school_id) then
    raise exception 'Cadastro indisponível.' using errcode='42501';
  end if;

  -- Lock the referenced person so a concurrent insert cannot add a dependency
  -- between the checks and removal of the school link.
  perform 1 from public.people where institution_id=p_institution_id and id=link.person_id for update;
  select e.name into linked_event
  from public.registrations r
  join public.events e on e.institution_id=r.institution_id and e.id=r.event_id
  where r.institution_id=p_institution_id and r.school_id=link.school_id
    and (exists(select 1 from public.registration_athletes a where a.registration_id=r.id and a.person_id=link.person_id)
      or exists(select 1 from public.registration_staff st where st.registration_id=r.id and st.person_id=link.person_id))
  order by (r.status='cancelled'), e.name, r.id
  limit 1;
  if found then
    raise exception 'Este cadastro tem histórico de inscrição no evento %. Minhas inscrições mostra apenas o evento selecionado e oculta inscrições canceladas.', linked_event
      using errcode='23514';
  end if;
  if exists(select 1 from public.registration_athletes where institution_id=p_institution_id and person_id=link.person_id)
     or exists(select 1 from public.registration_staff where institution_id=p_institution_id and person_id=link.person_id) then
    raise exception 'Este cadastro tem histórico de inscrição fora da escola selecionada e não pode ser excluído.' using errcode='23514';
  end if;
  if exists(select 1 from public.staff_event_entries where institution_id=p_institution_id and person_id=link.person_id)
     or exists(select 1 from public.staff_event_reviews where institution_id=p_institution_id and person_id=link.person_id) then
    raise exception 'Este cadastro tem histórico de comissão técnica em evento e não pode ser excluído.' using errcode='23514';
  end if;
  if exists(select 1 from public.event_participations ep
     join public.participant_documents d on d.institution_id=ep.institution_id and d.participation_id=ep.id
     where ep.institution_id=p_institution_id and ep.person_id=link.person_id) then
    raise exception 'Este cadastro tem documento vinculado e não pode ser excluído.' using errcode='23514';
  end if;
  if exists(select 1 from public.event_participations where institution_id=p_institution_id and person_id=link.person_id) then
    raise exception 'Este atleta tem cadastro preenchido em um evento. Esse cadastro é protegido mesmo sem uma inscrição na lista.' using errcode='23514';
  end if;
  if exists(select 1 from public.person_photos where institution_id=p_institution_id and person_id=link.person_id) then
    raise exception 'Este cadastro tem foto de identificação vinculada e não pode ser excluído.' using errcode='23514';
  end if;
  if exists(select 1 from public.event_badges where institution_id=p_institution_id and person_id=link.person_id) then
    raise exception 'Este cadastro tem crachá vinculado e não pode ser excluído.' using errcode='23514';
  end if;

  if exists(select 1 from public.legacy_id_mappings where institution_id=p_institution_id
     and ((entity_type='people' and target_id=link.person_id) or (entity_type='school_people' and target_id=link.id))) then
    raise exception 'Este cadastro tem histórico de importação e não pode ser excluído.' using errcode='23514';
  end if;

  delete from public.school_people where id=link.id;
  delete from public.people p
  where p.institution_id=p_institution_id and p.id=link.person_id
    and not exists(select 1 from public.school_people sp where sp.institution_id=p.institution_id and sp.person_id=p.id);
exception when foreign_key_violation then
  raise exception 'Este cadastro tem vínculos ou histórico e não pode ser excluído.' using errcode='23514';
end $$;

revoke all on function public.siep_delete_unused_record(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.siep_delete_unused_record(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
