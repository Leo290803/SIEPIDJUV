create or replace function siep_private.participation_matches_entry(
 p_participation uuid, category public.event_categories, proof public.event_proofs, athlete_gender text
) returns boolean
language sql stable set search_path=pg_catalog as $$
 select exists (
  select 1 from public.participation_categories pc
  join public.event_categories selected on selected.id=pc.category_id
  where pc.participation_id=p_participation and (
   selected.id=category.id or (
    selected.enabled and (
     (proof.id is not null and proof.gender is null and category.gender is null and selected.gender=athlete_gender)
     or (
      category.gender=athlete_gender and selected.gender is null
      and exists(select 1 from public.event_proofs mixed where mixed.category_id=selected.id and mixed.gender is null and mixed.enabled)
      and not exists (
       select 1 from public.document_requirements dr
       where dr.category_id=category.id and dr.enabled and dr.required
        and not exists (
         select 1 from public.participant_documents d
         join storage.objects o on o.bucket_id=d.bucket_id and o.name=d.object_path
         where d.participation_id=p_participation and d.requirement_id=dr.id
          and d.status='uploaded' and d.size_bytes<=dr.max_bytes
          and (not dr.image_only or d.mime_type in ('image/png','image/jpeg'))
        )
      )
     )
    )
    and selected.modality_id=category.modality_id
    and selected.birth_year_start is not distinct from category.birth_year_start
    and selected.birth_year_end is not distinct from category.birth_year_end
    and (category.birth_year_start is not null or
      regexp_replace(lower(selected.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$','') =
      regexp_replace(lower(category.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$',''))
   )
  )
 )
$$;
