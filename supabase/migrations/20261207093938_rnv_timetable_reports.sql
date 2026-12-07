create table public.rnv_timetable_reports (
  id uuid primary key default gen_random_uuid(),
  station_id text not null check (char_length(btrim(station_id)) between 1 and 160),
  station_name text not null check (char_length(btrim(station_name)) between 1 and 160),
  route_id text not null check (char_length(btrim(route_id)) between 1 and 160),
  route_name text not null check (char_length(btrim(route_name)) between 1 and 160),
  reason text not null check (reason in ('unpublished', 'expired')),
  reported_at timestamptz not null default now(),
  report_day date generated always as ((reported_at at time zone 'Asia/Tokyo')::date) stored,
  unique (station_id, route_id, reason, report_day)
);

alter table public.rnv_timetable_reports enable row level security;

revoke all on table public.rnv_timetable_reports from public, anon, authenticated;
grant insert (station_id, station_name, route_id, route_name, reason)
  on table public.rnv_timetable_reports to anon, authenticated;

create policy "RNV users can submit timetable reports"
  on public.rnv_timetable_reports for insert to anon, authenticated
  with check (true);
