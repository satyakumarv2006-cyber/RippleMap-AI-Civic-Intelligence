-- Shared-storage schema for the next integration step. Run in Supabase SQL Editor.
-- This creates the table and private image bucket; the current app still uses LocalStorage
-- until async CRUD is wired into dashboard/admin pages and authenticated RLS policies are chosen.
create table if not exists public.reports (
  id text primary key,
  category text not null check (category in ('Pothole','Garbage','Water leakage','Broken streetlight','Other')),
  user_selected_category text,
  description text not null check (char_length(description) between 1 and 2000),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  photo_path text,
  status text not null default 'Reported' check (status in ('Reported','Under Investigation','Resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ai_category text,
  ai_confidence double precision,
  ai_model text,
  is_recurring boolean not null default false,
  recurrence_count integer not null default 0,
  previous_matches jsonb not null default '[]'::jsonb
);

alter table public.reports enable row level security;
-- Intentionally no public read/write policy is created. Do not expose civic reports
-- publicly until access rules and an admin-authentication plan have been decided.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ripplemap-report-photos', 'ripplemap-report-photos', false, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
