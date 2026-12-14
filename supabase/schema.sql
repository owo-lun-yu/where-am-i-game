-- WHERE AM I？旅遊照片猜猜看：Supabase SQL 初始化
create extension if not exists pgcrypto;

create table if not exists public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 nickname text not null check(char_length(nickname) between 1 and 16),
 points integer not null default 0 check(points>=0),
 created_at timestamptz not null default now()
);
create table if not exists public.travel_posts(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 image_path text not null,
 country text not null check(char_length(country) between 1 and 60),
 city text not null check(char_length(city) between 1 and 80),
 place text not null check(char_length(place) between 1 and 120),
 caption text not null default '' check(char_length(caption)<=240),
 revealed boolean not null default false,
 guess_count integer not null default 0,
 created_at timestamptz not null default now()
);
create table if not exists public.travel_guesses(
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.travel_posts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 guess text not null check(char_length(guess) between 1 and 180),
 correct boolean not null default false,
 created_at timestamptz not null default now(),
 unique(post_id,user_id)
);
create index if not exists travel_posts_created_idx on public.travel_posts(created_at desc);
create index if not exists travel_posts_user_idx on public.travel_posts(user_id,created_at desc);
create index if not exists travel_guesses_user_idx on public.travel_guesses(user_id,created_at desc);

alter table public.profiles enable row level security;
alter table public.travel_posts enable row level security;
alter table public.travel_guesses enable row level security;
-- Public profile data is exposed only through safe views.
create policy "read profiles" on public.profiles for select to anon,authenticated using(true);
create policy "read own posts" on public.travel_posts for select to authenticated using(auth.uid()=user_id);
create policy "read own guesses" on public.travel_guesses for select to authenticated using(auth.uid()=user_id);

-- Public bucket for user-submitted travel photos. Do not upload sensitive images.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('travel-photos','travel-photos',true,8388608,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=8388608,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

create policy "public can view travel photos" on storage.objects for select using(bucket_id='travel-photos');
create policy "users upload own travel photos" on storage.objects for insert to authenticated
with check(bucket_id='travel-photos' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "users delete own travel photos" on storage.objects for delete to authenticated
using(bucket_id='travel-photos' and (storage.foldername(name))[1]=auth.uid()::text);

create or replace function public.set_nickname(p_nickname text)
returns void language plpgsql security definer set search_path=public
as $$
declare n text;
begin
 if auth.uid() is null then raise exception '請先登入'; end if;
 n:=regexp_replace(trim(coalesce(p_nickname,'')),'\s+',' ','g');
 if char_length(n)<1 or char_length(n)>16 then raise exception '暱稱需為 1 至 16 個字'; end if;
 insert into profiles(id,nickname) values(auth.uid(),n)
 on conflict(id) do update set nickname=excluded.nickname;
end; $$;

create or replace function public.create_travel_post(
 p_image_path text,p_country text,p_city text,p_place text,p_caption text default ''
) returns uuid language plpgsql security definer set search_path=public,storage
as $$
declare new_id uuid;
begin
 if auth.uid() is null then raise exception '請先登入'; end if;
 if not exists(select 1 from profiles where id=auth.uid()) then raise exception '請先設定暱稱'; end if;
 if char_length(trim(p_country)) not between 1 and 60 or char_length(trim(p_city)) not between 1 and 80 or char_length(trim(p_place)) not between 1 and 120 then raise exception '請正確填寫地點'; end if;
 if char_length(coalesce(p_caption,''))>240 then raise exception '照片故事不可超過 240 字'; end if;
 if not exists(select 1 from storage.objects where bucket_id='travel-photos' and name=p_image_path and (storage.foldername(name))[1]=auth.uid()::text) then
   raise exception '找不到你上傳的照片';
 end if;
 insert into travel_posts(user_id,image_path,country,city,place,caption)
 values(auth.uid(),p_image_path,trim(p_country),trim(p_city),trim(p_place),trim(coalesce(p_caption,'')))
 returning id into new_id;
 return new_id;
end; $$;

create or replace function public.submit_travel_guess(p_post_id uuid,p_guess text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare p travel_posts%rowtype; g text; is_correct boolean;
begin
 if auth.uid() is null then raise exception '請先登入'; end if;
 g:=lower(regexp_replace(trim(coalesce(p_guess,'')),'\s+','','g'));
 if char_length(g)<1 or char_length(g)>180 then raise exception '請輸入有效的地點猜測'; end if;
 select * into p from travel_posts where id=p_post_id for update;
 if not found then raise exception '找不到這張照片'; end if;
 if p.user_id=auth.uid() then raise exception '不能猜自己上傳的照片'; end if;
 if p.revealed then raise exception '這張照片的答案已經揭曉'; end if;
 is_correct := g=lower(regexp_replace(p.country||p.city||p.place,'\s+','','g'));
 insert into travel_guesses(post_id,user_id,guess,correct)
 values(p_post_id,auth.uid(),trim(p_guess),is_correct);
 update travel_posts set guess_count=guess_count+1,revealed=revealed or is_correct where id=p_post_id;
 if is_correct then update profiles set points=points+10 where id=auth.uid(); end if;
 return jsonb_build_object(
  'correct',is_correct,
  'country',case when is_correct then p.country else null end,
  'city',case when is_correct then p.city else null end,
  'place',case when is_correct then p.place else null end
 );
exception when unique_violation then
 raise exception '你已經猜過這張照片了，每張照片只能猜一次';
end; $$;

-- Feed view deliberately excludes country/place until a correct guess reveals the answer.
create or replace view public.travel_feed as
select p.id,p.user_id,p.image_path,
 case when p.revealed or p.user_id=auth.uid() then p.country else null end as country,
 case when p.revealed or p.user_id=auth.uid() then p.city else null end as city,
 case when p.revealed or p.user_id=auth.uid() then p.place else null end as place,
 p.caption,p.revealed,p.guess_count,p.created_at,pr.nickname
from public.travel_posts p join public.profiles pr on pr.id=p.user_id;

-- Per-player history: own guess and revealed location only.
create or replace view public.my_guess_history as
select g.id,g.post_id,g.user_id,g.guess,g.correct,g.created_at,
 case when p.revealed then p.city else null end as city
from public.travel_guesses g join public.travel_posts p on p.id=g.post_id
where g.user_id=auth.uid();

grant select on public.travel_feed to anon,authenticated;
grant select on public.my_guess_history to authenticated;
create or replace view public.site_stats as
select
 (select count(*)::integer from public.travel_posts) as posts,
 (select count(*)::integer from public.profiles) as players,
 (select count(*)::integer from public.travel_guesses) as guesses;
grant select on public.site_stats to anon,authenticated;
grant select on public.profiles to authenticated;
grant select on public.travel_posts to authenticated;
grant select on public.travel_guesses to authenticated;
grant execute on function public.set_nickname(text) to authenticated;
grant execute on function public.create_travel_post(text,text,text,text,text) to authenticated;
grant execute on function public.submit_travel_guess(uuid,text) to authenticated;

-- IMPORTANT: enable Anonymous Sign-Ins in Authentication > Providers.
-- Frontend uses only the anon/public key. Never expose service_role key.
