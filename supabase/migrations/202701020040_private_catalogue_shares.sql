-- Private catalogue references carried by ordinary direct messages.
-- No existing message, catalogue, personal memory or list is rewritten.
begin;

do $guard$
begin
  if to_regclass('public.direct_message_catalogue_shares') is not null
    or to_regprocedure('public.send_catalogue_share(uuid,text,uuid,text)') is not null
    or to_regprocedure('public.guard_shared_message_identity()') is not null
  then raise exception 'Catalogue message sharing already exists. Stop and inspect.'; end if;
  if to_regprocedure('public.start_direct_conversation(uuid)') is null
    or not exists(select 1 from pg_class where oid='public.messages'::regclass and relrowsecurity)
    or not exists(select 1 from pg_class where oid='public.conversations'::regclass and relrowsecurity)
  then raise exception 'Expected private messaging foundation is missing. Stop and inspect.'; end if;
  -- Sharing inherits the existing participant-only message read boundary.
  if (select count(*) from pg_policies where schemaname='public' and tablename='messages')<>3
    or (select count(*) from pg_policies where schemaname='public' and tablename='conversations')<>1
    or (select count(*) from pg_policies where schemaname='public' and roles=array['authenticated']::name[]
      and ((tablename='messages' and ((policyname='Participants can view messages' and cmd='SELECT')
        or (policyname='Participants can send messages' and cmd='INSERT')
        or (policyname='Recipients can mark messages read' and cmd='UPDATE')))
        or (tablename='conversations' and policyname='Participants can view conversations' and cmd='SELECT')))<>4
  then raise exception 'Unexpected messaging policies. Stop and inspect before extending private messages.'; end if;
end;
$guard$;

create table public.direct_message_catalogue_shares (
  message_id uuid primary key references public.messages(id) on delete cascade,
  target_kind text not null check (target_kind in ('experience','city','collection')),
  target_id uuid not null
);
alter table public.direct_message_catalogue_shares enable row level security;
revoke all on public.direct_message_catalogue_shares from public,anon,authenticated;
grant select on public.direct_message_catalogue_shares to authenticated;
create policy "Message participants can read catalogue references"
  on public.direct_message_catalogue_shares for select to authenticated
  using (exists(select 1 from public.messages m where m.id=direct_message_catalogue_shares.message_id));

-- The reference lives as long as the message, even if a catalogue entry is
-- later archived or removed. The recipient resolves it with normal catalogue
-- reads; this table intentionally contains no title, photo, private story,
-- completion, earned number, sender-owned list or other copied content.
-- Protect the association even if legacy messaging roles have broader update
-- grants than the original read_at-only grant. Marking read is unaffected.
create function public.guard_shared_message_identity()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
  if (new.id,new.conversation_id,new.sender_id,new.body,new.created_at)
       is distinct from (old.id,old.conversation_id,old.sender_id,old.body,old.created_at)
    and exists(select 1 from public.direct_message_catalogue_shares s where s.message_id=old.id)
  then raise exception 'A shared catalogue message cannot be rewritten.'; end if;
  return new;
end;
$guard$;
revoke all on function public.guard_shared_message_identity() from public,anon,authenticated;
create trigger guard_shared_message_identity
  before update of id,conversation_id,sender_id,body,created_at on public.messages
  for each row execute function public.guard_shared_message_identity();

-- One atomic transaction: validate the current public catalogue record,
-- reuse the existing recipient/privacy rule and create the message + reference.
-- Every invalid target gives the same error, without exposing private records.
create function public.send_catalogue_share(p_other_user_id uuid,p_target_kind text,p_target_id uuid,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $send$
declare
  v_user uuid:=auth.uid();
  v_conversation uuid;
  v_message uuid;
  v_body text:=trim(coalesce(p_note,''));
begin
  if v_user is null then raise exception 'Sign in to share a catalogue entry.' using errcode='42501'; end if;
  if p_target_id is null or p_target_kind is null or p_target_kind not in ('experience','city','collection') then
    raise exception 'This catalogue entry is not available to share.' using errcode='22023';
  end if;
  if char_length(v_body)>4000 then raise exception 'Keep the note within 4000 characters.' using errcode='22023'; end if;
  case p_target_kind
    when 'experience' then
      perform 1 from public.activities where id=p_target_id and publication_status='published' for share;
    when 'city' then
      perform 1 from public.cities where id=p_target_id for share;
    when 'collection' then
      perform 1 from public.catalogue_collections where id=p_target_id and publication_status='published' for share;
  end case;
  if not found then raise exception 'This catalogue entry is not available to share.' using errcode='22023'; end if;
  v_conversation:=public.start_direct_conversation(p_other_user_id);
  if v_body='' then
    v_body:=case p_target_kind when 'experience' then 'Shared an experience.' when 'city' then 'Shared a city.' else 'Shared a collection.' end;
  end if;
  insert into public.messages(conversation_id,sender_id,body)
  values(v_conversation,v_user,v_body) returning id into v_message;
  insert into public.direct_message_catalogue_shares(message_id,target_kind,target_id)
  values(v_message,p_target_kind,p_target_id);
  return jsonb_build_object('message_id',v_message,'conversation_id',v_conversation);
end;
$send$;
revoke all on function public.send_catalogue_share(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.send_catalogue_share(uuid,text,uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
