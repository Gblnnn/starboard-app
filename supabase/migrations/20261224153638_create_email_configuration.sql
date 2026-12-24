create table if not exists public.email_configuration (
  id text primary key,
  sender_email text not null,
  sender_name text not null,
  smtp_host text not null default 'smtp.gmail.com',
  smtp_port integer not null default 587,
  smtp_secure boolean not null default false,
  smtp_password_secret_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.email_configuration
  add column if not exists smtp_host text not null default 'smtp.gmail.com',
  add column if not exists smtp_port integer not null default 587,
  add column if not exists smtp_secure boolean not null default false,
  add column if not exists smtp_password_secret_id uuid;

alter table public.email_configuration
  drop column if exists emailjs_service_id,
  drop column if exists emailjs_template_id,
  drop column if exists emailjs_public_key;

alter table public.email_configuration enable row level security;

drop policy if exists "Admins can read email configuration" on public.email_configuration;
create policy "Admins can read email configuration"
on public.email_configuration
for select
to authenticated
using (
  exists (
    select 1
    from public.users
    where lower(users.email) = lower(auth.jwt() ->> 'email')
      and users.role = 'admin'
  )
);

create or replace function public.save_email_configuration(
  p_id text,
  p_sender_email text,
  p_sender_name text,
  p_smtp_host text,
  p_smtp_port integer,
  p_smtp_password text,
  p_smtp_secure boolean,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare
  v_is_admin boolean;
  v_existing_secret_id uuid;
  v_secret_id uuid;
begin
  select exists (
    select 1
    from public.users
    where lower(users.email) = lower(auth.jwt() ->> 'email')
      and users.role = 'admin'
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Only administrators can save email configuration';
  end if;

  if nullif(trim(p_sender_email), '') is null
    or nullif(trim(p_sender_name), '') is null
    or nullif(trim(p_smtp_host), '') is null
    or p_smtp_port is null
    or p_smtp_port <= 0 then
    raise exception 'All email configuration fields are required';
  end if;

  select smtp_password_secret_id
  into v_existing_secret_id
  from public.email_configuration
  where id = p_id;

  if nullif(trim(p_smtp_password), '') is null then
    if v_existing_secret_id is null then
      raise exception 'Gmail app password is required';
    end if;
    v_secret_id := v_existing_secret_id;
  else
    v_secret_id := vault.create_secret(
      p_smtp_password,
      'email_configuration_' || p_id,
      'Encrypted Gmail SMTP password'
    );
  end if;

  insert into public.email_configuration (
    id,
    sender_email,
    sender_name,
    smtp_host,
    smtp_port,
    smtp_secure,
    smtp_password_secret_id,
    active,
    updated_at
  )
  values (
    p_id,
    trim(p_sender_email),
    trim(p_sender_name),
    trim(p_smtp_host),
    p_smtp_port,
    p_smtp_secure,
    v_secret_id,
    p_active,
    now()
  )
  on conflict (id) do update
  set
    sender_email = excluded.sender_email,
    sender_name = excluded.sender_name,
    smtp_host = excluded.smtp_host,
    smtp_port = excluded.smtp_port,
    smtp_secure = excluded.smtp_secure,
    smtp_password_secret_id = excluded.smtp_password_secret_id,
    active = excluded.active,
    updated_at = now();
end;
$$;

revoke all on function public.save_email_configuration(
  text, text, text, text, integer, text, boolean, boolean
) from public;

grant execute on function public.save_email_configuration(
  text, text, text, text, integer, text, boolean, boolean
) to authenticated;
