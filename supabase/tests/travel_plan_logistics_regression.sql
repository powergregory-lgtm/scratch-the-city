-- Disposable fixture only. All synthetic plan rows and catalogue entries are rolled back.
begin;
do $baseline$
begin
  if exists(select 1 from public.travel_plan_logistics) then
    raise exception 'FAIL: migration generated logistics for existing plans';
  end if;
end;
$baseline$;
insert into auth.users(id) values
 ('84930000-0000-4000-8000-000000000001'),
 ('84930000-0000-4000-8000-000000000002'),
 ('84930000-0000-4000-8000-000000000003'),
 ('84930000-0000-4000-8000-000000000004');
insert into public.profiles(id,is_public,username) values
 ('84930000-0000-4000-8000-000000000001',true,'fixture-logistics-owner'),
 ('84930000-0000-4000-8000-000000000002',true,'fixture-logistics-member'),
 ('84930000-0000-4000-8000-000000000003',true,'fixture-logistics-pending'),
 ('84930000-0000-4000-8000-000000000004',true,'fixture-logistics-stranger');
insert into public.travel_plans(id,owner_id,name) values
 ('84940000-0000-4000-8000-000000000001','84930000-0000-4000-8000-000000000001','Fixture shared itinerary'),
 ('84940000-0000-4000-8000-000000000002','84930000-0000-4000-8000-000000000001','Fixture separate trip');
insert into public.travel_plan_members(plan_id,user_id,status) values
 ('84940000-0000-4000-8000-000000000001','84930000-0000-4000-8000-000000000002','accepted'),
 ('84940000-0000-4000-8000-000000000001','84930000-0000-4000-8000-000000000003','pending');
insert into public.travel_plan_areas(id,plan_id,name) values
 ('84950000-0000-4000-8000-000000000001','84940000-0000-4000-8000-000000000001','Main neighbourhood'),
 ('84950000-0000-4000-8000-000000000002','84940000-0000-4000-8000-000000000002','Other trip neighbourhood'),
 ('84950000-0000-4000-8000-000000000003','84940000-0000-4000-8000-000000000001','Logistics-only neighbourhood');

set role authenticated;
do $test$
declare
  admin_id uuid:='00000000-0000-4000-8000-000000000001';
  owner_id uuid:='84930000-0000-4000-8000-000000000001';
  member_id uuid:='84930000-0000-4000-8000-000000000002';
  pending_id uuid:='84930000-0000-4000-8000-000000000003';
  stranger_id uuid:='84930000-0000-4000-8000-000000000004';
  trip uuid:='84940000-0000-4000-8000-000000000001';
  other_trip uuid:='84940000-0000-4000-8000-000000000002';
  area uuid:='84950000-0000-4000-8000-000000000001';
  other_area uuid:='84950000-0000-4000-8000-000000000002';
  note_area uuid:='84950000-0000-4000-8000-000000000003';
  itinerary_day date:='2027-06-01';
  country_id uuid; fixture_city uuid; activity_one uuid; activity_two uuid; x uuid;
  item_one uuid; item_two uuid; hotel uuid; note_id uuid; other_logistics uuid;
  snapshot jsonb; order_rows jsonb; result jsonb; row_total int; i int; member_candidate uuid;
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  country_id:=(public.manage_catalogue_geography('create_country','Fixture Logistics Country',null,null,null,null,null,'Logistics fixture')->>'id')::uuid;
  fixture_city:=(public.manage_catalogue_geography('create_city','Fixture Logistics City',country_id,null,null,null,null,'Logistics fixture')->>'id')::uuid;
  for i in 1..2 loop
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(fixture_city,'Logistics test experience '||i,'draft','unverified',false) returning id into x;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=x;
    perform public.apply_catalogue_editorial_action(x,'verify',snapshot);
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=x;
    perform public.apply_catalogue_editorial_action(x,'publish',snapshot);
    if i=1 then activity_one:=x;else activity_two:=x;end if;
  end loop;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.travel_plan_activities(plan_id,area_id,activity_id,added_by,planned_date,planned_time,position)
    values(trip,area,activity_one,owner_id,itinerary_day,'12:00',8) returning id into item_one;
  insert into public.travel_plan_activities(plan_id,area_id,activity_id,added_by,planned_date,position)
    values(trip,area,activity_two,owner_id,itinerary_day,18) returning id into item_two;
  insert into public.travel_plan_logistics(plan_id,area_id,added_by,entry_kind,title,location,booking_reference,notes,planned_date,planned_time,position)
    values(trip,area,owner_id,'accommodation','Hotel check-in','Fixture Hotel','TEST-ONLY-123','Shared note',itinerary_day,'09:00',4) returning id into hotel;
  insert into public.travel_plan_logistics(plan_id,area_id,added_by,entry_kind,title,planned_date,position)
    values(other_trip,null,owner_id,'transport','Train to airport',itinerary_day,0) returning id into other_logistics;

  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if not exists(select 1 from public.travel_plan_logistics where id=hotel and booking_reference='TEST-ONLY-123')
    or exists(select 1 from public.travel_plan_logistics where id=other_logistics)
  then raise exception 'FAIL: accepted member read boundary';end if;
  update public.travel_plan_logistics set title='Updated hotel check-in',notes='Bring the shared itinerary' where id=hotel;
  if not exists(select 1 from public.travel_plan_logistics where id=hotel and title='Updated hotel check-in' and added_by=owner_id and updated_at>=created_at)
  then raise exception 'FAIL: collaborator edit or contribution identity'; end if;
  insert into public.travel_plan_logistics(plan_id,area_id,added_by,entry_kind,title,planned_date,position)
    values(trip,note_area,member_id,'note','Buy a transit pass',itinerary_day,12) returning id into note_id;
  begin
    insert into public.travel_plan_logistics(plan_id,added_by,entry_kind,title)
      values(trip,owner_id,'note','Forged contributor');
    raise exception using errcode='XX000',message='FAIL: spoofed contributor';
  exception when insufficient_privilege then null;end;
  begin
    update public.travel_plan_logistics set area_id=other_area where id=note_id;
    raise exception using errcode='XX000',message='FAIL: cross-plan neighbourhood accepted';
  exception when foreign_key_violation then null;end;
  begin
    update public.travel_plan_logistics set plan_id=other_trip where id=note_id;
    raise exception using errcode='XX000',message='FAIL: plan identity mutable';
  exception when insufficient_privilege then null;end;
  begin
    update public.travel_plan_logistics set added_by=owner_id where id=note_id;
    raise exception using errcode='XX000',message='FAIL: contribution identity mutable';
  exception when insufficient_privilege then null;end;
  begin
    insert into public.travel_plan_logistics(plan_id,added_by,entry_kind,title)
      values(trip,member_id,'experience','Invalid catalogue impersonation');
    raise exception using errcode='XX000',message='FAIL: invalid kind accepted';
  exception when check_violation then null;end;
  begin
    insert into public.travel_plan_logistics(plan_id,added_by,entry_kind,title)
      values(trip,member_id,'note',E' \t ');
    raise exception using errcode='XX000',message='FAIL: blank title accepted';
  exception when check_violation then null;end;
  delete from public.travel_plan_logistics where id=note_id;
  get diagnostics row_total=row_count;
  if row_total<>0 or not exists(select 1 from public.travel_plan_logistics where id=note_id) then raise exception 'FAIL: member could remove logistics';end if;
  begin
    delete from public.travel_plan_areas where id=note_area;
    raise exception using errcode='XX000',message='FAIL: nonempty logistics neighbourhood deleted';
  exception when foreign_key_violation then null;end;

  select jsonb_agg(jsonb_build_object('kind',q.kind,'id',q.id,'position',q.position,'planned_time',q.planned_time) order by q.kind,q.id) into snapshot from (
    select 'experience'::text kind,id,position,planned_time from public.travel_plan_activities where plan_id=trip and planned_date=itinerary_day
    union all select 'logistics'::text,id,position,planned_time from public.travel_plan_logistics where plan_id=trip and planned_date=itinerary_day
  ) q;
  order_rows:=jsonb_build_array(
    jsonb_build_object('kind','logistics','id',hotel),jsonb_build_object('kind','experience','id',item_one),
    jsonb_build_object('kind','logistics','id',note_id),jsonb_build_object('kind','experience','id',item_two));
  begin
    perform public.set_travel_plan_day_order(trip,itinerary_day,snapshot,
      jsonb_build_array(order_rows->1,order_rows->0,order_rows->2,order_rows->3));
    raise exception using errcode='XX000',message='FAIL: timed reversal accepted';
  exception when invalid_parameter_value then null;end;
  begin
    perform public.set_travel_plan_day_order(trip,itinerary_day,snapshot,order_rows #- '{3}');
    raise exception using errcode='XX000',message='FAIL: incomplete order accepted';
  exception when invalid_parameter_value then null;end;
  begin
    perform public.set_travel_plan_day_order(trip,itinerary_day,snapshot,jsonb_set(order_rows,'{3}',order_rows->2));
    raise exception using errcode='XX000',message='FAIL: duplicate order accepted';
  exception when invalid_parameter_value then null;end;
  begin
    perform public.set_travel_plan_day_order(trip,itinerary_day,snapshot,jsonb_set(order_rows,'{3}',jsonb_build_object('kind','logistics','id',other_logistics)));
    raise exception using errcode='XX000',message='FAIL: forged cross-trip order accepted';
  exception when invalid_parameter_value then null;end;

  result:=public.set_travel_plan_day_order(trip,itinerary_day,snapshot,order_rows);
  if jsonb_array_length(result)<>4
    or not exists(select 1 from public.travel_plan_logistics where id=hotel and position=0 and planned_time='09:00')
    or not exists(select 1 from public.travel_plan_activities where id=item_one and position=1 and planned_time='12:00')
    or not exists(select 1 from public.travel_plan_logistics where id=note_id and position=2 and planned_time is null)
    or not exists(select 1 from public.travel_plan_activities where id=item_two and position=3 and planned_time is null)
  then raise exception 'FAIL: mixed chronological order not committed';end if;
  begin
    perform public.set_travel_plan_day_order(trip,itinerary_day,snapshot,order_rows);
    raise exception using errcode='XX000',message='FAIL: stale order snapshot accepted';
  exception when serialization_failure then null;end;
  if exists(select 1 from public.point_transactions where user_id in(owner_id,member_id))
    or exists(select 1 from public.completions where user_id in(owner_id,member_id))
    or exists(select 1 from public.personal_experiences where user_id in(owner_id,member_id))
  then raise exception 'FAIL: logistics created accomplishment or reward';end if;

  foreach member_candidate in array array[pending_id,stranger_id] loop
    perform set_config('request.jwt.claim.sub',member_candidate::text,true);
    if exists(select 1 from public.travel_plan_logistics where plan_id=trip) then raise exception 'FAIL: unaccepted user could read logistics';end if;
    update public.travel_plan_logistics set notes='Privacy breach' where id=hotel;
    get diagnostics row_total=row_count;
    if row_total<>0 then raise exception 'FAIL: unaccepted user could edit logistics';end if;
    begin
      insert into public.travel_plan_logistics(plan_id,added_by,entry_kind,title)
        values(trip,member_candidate,'note','Unauthorized entry');
      raise exception using errcode='XX000',message='FAIL: unaccepted user could add logistics';
    exception when insufficient_privilege then null;end;
    begin
      perform public.set_travel_plan_day_order(trip,itinerary_day,result,order_rows);
      raise exception using errcode='XX000',message='FAIL: unaccepted user could reorder';
    exception when insufficient_privilege then null;end;
  end loop;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if not exists(select 1 from public.travel_plan_logistics where id=note_id and added_by=member_id and position=2)
    or not exists(select 1 from public.travel_plan_logistics where id=hotel and notes='Bring the shared itinerary')
  then raise exception 'FAIL: owner did not see member changes';end if;
  delete from public.travel_plan_areas where id=other_area;
  begin
    delete from public.travel_plans where id=other_trip;
    raise exception using errcode='XX000',message='FAIL: logistics-only trip deleted';
  exception when foreign_key_violation then null;end;
  delete from public.travel_plan_logistics where id=note_id;
  get diagnostics row_total=row_count;
  if row_total<>1 then raise exception 'FAIL: owner could not delete logistics';end if;
  delete from public.travel_plan_areas where id=note_area;
  get diagnostics row_total=row_count;
  if row_total<>1 then raise exception 'FAIL: empty neighbourhood still blocked';end if;
  delete from public.travel_plan_logistics where id=other_logistics;
  delete from public.travel_plans where id=other_trip;
  get diagnostics row_total=row_count;
  if row_total<>1 then raise exception 'FAIL: empty trip still blocked';end if;
  if (select count(*) from public.travel_plan_activities where plan_id=trip)<>2 then raise exception 'FAIL: logistics removal affected experiences';end if;
end;
$test$;
reset role;

do $grants$
begin
  if has_any_column_privilege('anon','public.travel_plan_logistics','SELECT,INSERT,UPDATE')
    or has_table_privilege('anon','public.travel_plan_logistics','DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.travel_plan_logistics','TRUNCATE')
    or has_column_privilege('authenticated','public.travel_plan_logistics','plan_id','UPDATE')
    or has_column_privilege('authenticated','public.travel_plan_logistics','added_by','UPDATE')
    or has_column_privilege('authenticated','public.travel_plan_logistics','created_at','INSERT,UPDATE')
    or has_function_privilege('anon','public.set_travel_plan_day_order(uuid,date,jsonb,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.set_travel_plan_day_order(uuid,date,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.touch_travel_plan_logistics()','EXECUTE')
  then raise exception 'FAIL: logistics grants too broad';end if;
end;
$grants$;
rollback;
select 'PASS: private shared logistics, accepted-member access, owner removal, area/trip safeguards, atomic mixed day ordering, chronological and stale-order protection, no rewards';
