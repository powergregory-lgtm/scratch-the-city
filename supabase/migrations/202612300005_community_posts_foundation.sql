-- Community posts: a flexible social feed separate from completed memories.
-- Existing completions remain private unless explicitly shared through their
-- existing sharing controls. This migration does not change completion policies.

create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  post_type text not null check (post_type in (
    'completed_experience',
    'upcoming_adventure',
    'discovery',
    'recommendation',
    'travel_story',
    'inspired_by'
  )),
  title text,
  body text not null check (length(trim(body)) > 0),
  image_path text,
  activity_id uuid references public.activities(id) on delete set null,
  city_id uuid references public.cities(id) on delete set null,
  visibility text not null default 'public'
    check (visibility in ('public', 'followers', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists community_posts_feed_idx
  on public.community_posts (created_at desc);
create index if not exists community_posts_author_feed_idx
  on public.community_posts (author_id, created_at desc);
create index if not exists community_posts_activity_idx
  on public.community_posts (activity_id)
  where activity_id is not null;
create index if not exists community_posts_city_idx
  on public.community_posts (city_id)
  where city_id is not null;

alter table public.community_posts enable row level security;
grant select, insert, update, delete on public.community_posts to authenticated;

-- Public posts are discoverable only when the author's profile is public.
-- Followers-only posts require an explicit follow relationship.
-- Private posts and posts on private profiles are visible only to their author.
drop policy if exists "Community posts are visible according to profile and post privacy" on public.community_posts;
create policy "Community posts are visible according to profile and post privacy"
  on public.community_posts for select
  using (
    auth.uid() = author_id
    or exists (
      select 1
      from public.profiles p
      where p.id = community_posts.author_id
        and p.is_public = true
        and (
          community_posts.visibility = 'public'
          or (
            community_posts.visibility = 'followers'
            and exists (
              select 1 from public.profile_follows f
              where f.follower_id = auth.uid()
                and f.followed_id = community_posts.author_id
            )
          )
        )
    )
  );

drop policy if exists "Users can create their own community posts" on public.community_posts;
create policy "Users can create their own community posts"
  on public.community_posts for insert
  with check (auth.uid() = author_id);

drop policy if exists "Users can update their own community posts" on public.community_posts;
create policy "Users can update their own community posts"
  on public.community_posts for update
  using (auth.uid() = author_id)
  with check (auth.uid() = author_id);

drop policy if exists "Users can delete their own community posts" on public.community_posts;
create policy "Users can delete their own community posts"
  on public.community_posts for delete
  using (auth.uid() = author_id);

-- Likes are unique per person and post.
create table if not exists public.community_post_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.community_post_likes enable row level security;
grant select, insert, delete on public.community_post_likes to authenticated;

drop policy if exists "Likes are visible with their community post" on public.community_post_likes;
create policy "Likes are visible with their community post"
  on public.community_post_likes for select
  using (exists (
    select 1 from public.community_posts p
    where p.id = community_post_likes.post_id
  ));

drop policy if exists "Users can like visible community posts" on public.community_post_likes;
create policy "Users can like visible community posts"
  on public.community_post_likes for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.community_posts p
      where p.id = community_post_likes.post_id
    )
  );

drop policy if exists "Users can remove their own community post likes" on public.community_post_likes;
create policy "Users can remove their own community post likes"
  on public.community_post_likes for delete
  using (auth.uid() = user_id);

-- Comments inherit the visibility of their parent post.
create table if not exists public.community_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists community_post_comments_feed_idx
  on public.community_post_comments (post_id, created_at);

alter table public.community_post_comments enable row level security;
grant select, insert, update, delete on public.community_post_comments to authenticated;

drop policy if exists "Comments are visible with their community post" on public.community_post_comments;
create policy "Comments are visible with their community post"
  on public.community_post_comments for select
  using (exists (
    select 1 from public.community_posts p
    where p.id = community_post_comments.post_id
  ));

drop policy if exists "Users can comment on visible community posts" on public.community_post_comments;
create policy "Users can comment on visible community posts"
  on public.community_post_comments for insert
  with check (
    auth.uid() = author_id
    and exists (
      select 1 from public.community_posts p
      where p.id = community_post_comments.post_id
    )
  );

drop policy if exists "Users can edit their own community comments" on public.community_post_comments;
create policy "Users can edit their own community comments"
  on public.community_post_comments for update
  using (auth.uid() = author_id)
  with check (auth.uid() = author_id);

drop policy if exists "Users can delete their own community comments" on public.community_post_comments;
create policy "Users can delete their own community comments"
  on public.community_post_comments for delete
  using (
    auth.uid() = author_id
    or exists (
      select 1 from public.community_posts p
      where p.id = community_post_comments.post_id
        and p.author_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';
