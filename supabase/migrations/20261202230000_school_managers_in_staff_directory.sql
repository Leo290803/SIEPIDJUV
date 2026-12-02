create function siep_private.add_school_manager_to_staff() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if new.role = 'responsible' and not new.archived then
    insert into public.school_people(institution_id,school_id,person_id,role,status,position)
    select new.institution_id,new.school_id,p.id,'staff','approved','Gestor escolar'
    from public.people p
    where p.institution_id=new.institution_id and p.id=new.person_id and not p.archived
      and p.cpf is not null and p.birth_date is not null and p.gender is not null
    on conflict (institution_id,school_id,person_id,role) do nothing;
  end if;
  return new;
end $$;

revoke all on function siep_private.add_school_manager_to_staff() from public,anon,authenticated;

create trigger add_school_manager_to_staff
after update of position on public.school_people
for each row when (new.role='responsible')
execute function siep_private.add_school_manager_to_staff();

insert into public.school_people(institution_id,school_id,person_id,role,status,position)
select sp.institution_id,sp.school_id,sp.person_id,'staff','approved','Gestor escolar'
from public.school_people sp
join public.people p on p.institution_id=sp.institution_id and p.id=sp.person_id
where sp.role='responsible' and not sp.archived and sp.status in ('pending','approved') and not p.archived
  and p.cpf is not null and p.birth_date is not null and p.gender is not null
on conflict (institution_id,school_id,person_id,role) do nothing;
