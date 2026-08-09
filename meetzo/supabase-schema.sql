-- Meetzo Database Schema for Supabase
-- Run this in Supabase SQL Editor

-- Enable required extensions
create extension if not exists "uuid-ossp";

-- PROFILES TABLE
create table if not exists profiles (
  id uuid primary key default uuid_generate_v4(),
  uid text unique not null,
  email text,
  full_name text default 'New User',
  age integer,
  gender text check (gender in ('woman', 'man', 'non_binary', 'prefer_not_to_say')),
  looking_for text default 'everyone' check (looking_for in ('woman', 'man', 'everyone')),
  bio text default '',
  location text default '',
  latitude double precision,
  longitude double precision,
  height integer,
  occupation text default '',
  education text default '',
  interests text[] default '{}',
  photos text[] default '{}',
  verified text default 'unverified' check (verified in ('unverified', 'pending', 'verified', 'rejected')),
  smoking text default 'prefer_not_to_say' check (smoking in ('no', 'yes_occasionally', 'yes_regularly', 'prefer_not_to_say')),
  drinking text default 'prefer_not_to_say' check (drinking in ('no', 'socially', 'regularly', 'prefer_not_to_say')),
  plan_tier text default 'free' check (plan_tier in ('free', 'premium_monthly', 'premium_yearly')),
  premium_status text default 'inactive' check (premium_status in ('inactive', 'active', 'expired')),
  premium_expires_at timestamptz,
  boost_active boolean default false,
  boost_expires_at timestamptz,
  moderation_status text default 'clear' check (moderation_status in ('clear', 'suspended', 'banned')),
  likes_remaining integer default 10,
  daily_likes_reset timestamptz,
  public_key text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- MATCHES TABLE
create table if not exists matches (
  id text primary key,
  users text[] not null,
  created_at timestamptz default now(),
  last_message_at timestamptz,
  last_message text,
  unread_by text[] default '{}'
);

-- LIKES TABLE
create table if not exists likes (
  id uuid primary key default uuid_generate_v4(),
  from_uid text not null,
  to_uid text not null,
  created_at timestamptz default now(),
  is_super_like boolean default false,
  unique(from_uid, to_uid)
);

-- SWIPES TABLE
create table if not exists swipes (
  id uuid primary key default uuid_generate_v4(),
  swiper_uid text not null,
  target_uid text not null,
  action text check (action in ('like', 'pass', 'super_like')),
  created_at timestamptz default now(),
  unique(swiper_uid, target_uid)
);

-- MESSAGES TABLE
create table if not exists messages (
  id text primary key,
  match_id text not null references matches(id) on delete cascade,
  sender_uid text not null,
  encrypted_content text not null,
  encrypted_key text not null,
  iv text not null,
  timestamp timestamptz default now(),
  read boolean default false
);

-- INDEXES for performance
create index if not exists idx_profiles_uid on profiles(uid);
create index if not exists idx_profiles_moderation on profiles(moderation_status);
create index if not exists idx_matches_users on matches using gin(users);
create index if not exists idx_likes_from on likes(from_uid);
create index if not exists idx_likes_to on likes(to_uid);
create index if not exists idx_swipes_swiper on swipes(swiper_uid);
create index if not exists idx_messages_match on messages(match_id);
create index if not exists idx_messages_timestamp on messages(timestamp);

-- FUNCTION: decrement likes on swipe
create or replace function decrement_likes(user_uid text)
returns void as $$
begin
  update profiles
  set likes_remaining = greatest(0, likes_remaining - 1)
  where uid = user_uid;
end;
$$ language plpgsql;

-- ROW LEVEL SECURITY
alter table profiles enable row level security;
alter table matches enable row level security;
alter table likes enable row level security;
alter table swipes enable row level security;
alter table messages enable row level security;

-- PROFILES POLICIES
create policy "Users can view all profiles" on profiles for select using (true);
create policy "Users can insert own profile" on profiles for insert with check (uid = current_setting('request.jwt.claims', true)::json->>'sub');
create policy "Users can update own profile" on profiles for update using (uid = current_setting('request.jwt.claims', true)::json->>'sub');

-- MATCHES POLICIES
create policy "Users can view own matches" on matches for select using (users @> array[current_setting('request.jwt.claims', true)::json->>'sub']);
create policy "Users can insert matches" on matches for insert with check (true);

-- LIKES POLICIES
create policy "Users can view own likes" on likes for select using (from_uid = current_setting('request.jwt.claims', true)::json->>'sub' or to_uid = current_setting('request.jwt.claims', true)::json->>'sub');
create policy "Users can insert own likes" on likes for insert with check (from_uid = current_setting('request.jwt.claims', true)::json->>'sub');

-- SWIPES POLICIES
create policy "Users can view own swipes" on swipes for select using (swiper_uid = current_setting('request.jwt.claims', true)::json->>'sub');
create policy "Users can insert own swipes" on swipes for insert with check (swiper_uid = current_setting('request.jwt.claims', true)::json->>'sub');

-- MESSAGES POLICIES
create policy "Users can view match messages" on messages for select using (true);
create policy "Users can insert messages" on messages for insert with check (true);
