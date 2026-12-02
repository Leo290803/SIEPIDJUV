create index registration_athletes_person_school_idx
  on public.registration_athletes(institution_id, person_id, school_id);

create function public.siep_athlete_registrations(
  p_institution_id uuid, p_link_id uuid, p_history boolean default false, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  athlete public.school_people;
  result jsonb;
begin
  select * into athlete from public.school_people
  where institution_id=p_institution_id and id=p_link_id and role='athlete';
  if not found or not siep_private.can_school(p_institution_id,athlete.school_id) then
    raise exception 'Cadastro indisponível.' using errcode='42501';
  end if;
  if p_history is null or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'Consulta inválida.' using errcode='22023';
  end if;

  with matching as materialized (
    select r.id,e.name as event_name,e.edition,m.name as modality,c.name as category,
      c.gender,p.name as proof,r.status,a.active,r.created_at
    from public.registration_athletes a
    join public.registrations r on (r.institution_id,r.event_id,r.school_id,r.id)=
      (a.institution_id,a.event_id,a.school_id,a.registration_id)
    join public.events e on e.institution_id=r.institution_id and e.id=r.event_id
    join public.event_categories c on c.institution_id=r.institution_id and c.event_id=r.event_id and c.id=r.category_id
    join public.event_modalities m on m.institution_id=c.institution_id and m.event_id=c.event_id and m.id=c.modality_id
    left join public.event_proofs p on p.institution_id=r.institution_id and p.event_id=r.event_id and p.id=coalesce(a.proof_id,r.proof_id)
    where a.institution_id=p_institution_id and a.person_id=athlete.person_id and a.school_id=athlete.school_id
      and (r.status='cancelled' or not a.active)=p_history
  ), page as (
    select * from matching order by created_at desc,id offset p_offset limit 10
  )
  select jsonb_build_object('total',(select count(*) from matching),
    'rows',coalesce((select jsonb_agg(to_jsonb(page)-'created_at' order by created_at desc,id) from page),'[]'))
  into result;
  return result;
end $$;

revoke all on function public.siep_athlete_registrations(uuid,uuid,boolean,integer) from public,anon;
grant execute on function public.siep_athlete_registrations(uuid,uuid,boolean,integer) to authenticated;
notify pgrst,'reload schema';
