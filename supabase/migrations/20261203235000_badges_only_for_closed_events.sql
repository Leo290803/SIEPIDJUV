create or replace function public.siep_issue_event_badges(p_event_id uuid,p_entries jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare event public.events;institution public.institutions;entry jsonb;candidate jsonb;candidates jsonb;result jsonb:='[]';badge public.event_badges;next_version integer;person_uuid uuid;school_uuid uuid;badge_role text;seen text[]:=array[]::text[];key text;template jsonb;
begin
 select * into event from public.events where id=p_event_id for update;
 if not found then raise exception 'Evento indisponível' using errcode='P0002';end if;
 perform siep_private.require_staff(event.institution_id);
 if event.status<>'closed' then raise exception 'Encerre o evento antes de emitir crachás.' using errcode='23514';end if;
 if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'Selecione as pessoas para emitir' using errcode='23514';end if;
 if jsonb_array_length(p_entries) not between 1 and 50 then raise exception 'Emita de 1 a 50 crachás por lote' using errcode='23514';end if;
 select * into institution from public.institutions where id=event.institution_id;
 select coalesce(jsonb_agg(to_jsonb(c)),'[]') into candidates from siep_private.badge_rows(event.id,null,null,'') c where exists(select 1 from jsonb_array_elements(p_entries) e where e->>'person_id'=c.person_id::text and e->>'school_id'=c.school_id::text and e->>'role'=c.role);
 for entry in select value from jsonb_array_elements(p_entries) loop
  person_uuid:=(entry->>'person_id')::uuid;school_uuid:=(entry->>'school_id')::uuid;badge_role:=entry->>'role';
  key:=coalesce(person_uuid::text,'')||':'||coalesce(school_uuid::text,'')||':'||coalesce(badge_role,'');
  if key=any(seen) then raise exception 'Não repita uma pessoa/papel no lote' using errcode='23514';end if;
  seen:=array_append(seen,key);
  select value into candidate from jsonb_array_elements(candidates) where value->>'person_id'=person_uuid::text and value->>'school_id'=school_uuid::text and value->>'role'=badge_role;
  if candidate is null then raise exception 'Pessoa sem vínculo e inscrição aprovados neste evento' using errcode='23514';end if;
  if candidate->>'photo_id' is null then raise exception 'Complete a foto de identificação antes de emitir o crachá' using errcode='23514';end if;
  template:=siep_private.badge_template_snapshot(event.id,badge_role);
  if template is null then
   template:=siep_private.ensure_default_badge_template(event.institution_id,badge_role);
  end if;
  candidate:=candidate||siep_private.badge_dynamic_data(event.id,school_uuid,person_uuid,badge_role)||jsonb_build_object('badge_template',case when template is null then null else jsonb_build_object('id',template->'id','version_id',template->'version_id','version',template->'version') end);
  if badge_role='athlete' then
   if template is not null and not (template->'layout'->'fields') @> '[{"key":"categories"}]' then
    raise exception 'Adicione o campo Categorias ao modelo de atleta e salve antes de emitir' using errcode='23514';
   end if;
   if template is null then
    if template is null then
   template:=siep_private.ensure_default_badge_template(event.institution_id,badge_role);
  end if;
  candidate:=candidate||jsonb_build_object('athlete_category',candidate->'categories');
   end if;
  end if;
  select coalesce(max(version),0)+1 into next_version from public.event_badges where event_id=event.id and school_id=school_uuid and person_id=person_uuid and role=badge_role;
  update public.event_badges set is_current=false where event_id=event.id and school_id=school_uuid and person_id=person_uuid and role=badge_role and is_current;
  insert into public.event_badges(institution_id,event_id,school_id,person_id,role,photo_id,version,snapshot,issued_by,template_version_id)
  values(event.institution_id,event.id,school_uuid,person_uuid,badge_role,(candidate->>'photo_id')::uuid,next_version,candidate||jsonb_build_object('event_name',event.name,'edition',event.edition,'institution_name',institution.name,'event_id',event.id),auth.uid(),(template->>'version_id')::uuid) returning * into badge;
  result:=result||jsonb_build_array(to_jsonb(badge)||jsonb_build_object('snapshot',badge.snapshot||jsonb_build_object('badge_template',template)));
 end loop;
 return result;
end $$;
