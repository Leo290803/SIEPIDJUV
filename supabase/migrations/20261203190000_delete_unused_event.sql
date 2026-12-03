create function public.siep_delete_unused_event(p_institution_id uuid, p_event_id uuid)
returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform siep_private.require_staff(p_institution_id);
  perform 1 from public.events
    where institution_id=p_institution_id and id=p_event_id for update;
  if not found then
    raise exception 'Evento indisponível.' using errcode='42501';
  end if;

  if exists(select 1 from public.registrations where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.event_participations where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.staff_event_entries where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.staff_event_reviews where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.event_badges where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.event_configuration_versions where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.legacy_id_mappings where institution_id=p_institution_id and entity_type='events' and target_id=p_event_id) then
    raise exception 'Este evento tem participantes, inscrições ou histórico e não pode ser excluído.' using errcode='23514';
  end if;
  if exists(select 1 from public.badge_templates where institution_id=p_institution_id and event_id=p_event_id)
     or exists(select 1 from public.badge_art_assets where institution_id=p_institution_id and event_id=p_event_id) then
    raise exception 'Este evento tem arte ou modelo de crachá vinculado e não pode ser excluído.' using errcode='23514';
  end if;

  delete from public.school_event_contexts where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_rules where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.document_requirements where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_fields where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_staff_roles where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_proofs where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_categories where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.event_modalities where institution_id=p_institution_id and event_id=p_event_id;
  delete from public.events where institution_id=p_institution_id and id=p_event_id;
exception when foreign_key_violation then
  raise exception 'Este evento tem vínculos protegidos e não pode ser excluído.' using errcode='23514';
end $$;

revoke all on function public.siep_delete_unused_event(uuid,uuid) from public,anon;
grant execute on function public.siep_delete_unused_event(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
