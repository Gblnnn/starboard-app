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
  v_secret_name text;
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

  v_secret_name := 'email_configuration_' || p_id;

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
    if v_existing_secret_id is null then
      select id
      into v_existing_secret_id
      from vault.secrets
      where name = v_secret_name;
    end if;

    if v_existing_secret_id is null then
      v_secret_id := vault.create_secret(
        p_smtp_password,
        v_secret_name,
        'Encrypted Gmail SMTP password'
      );
    else
      perform vault.update_secret(
        v_existing_secret_id,
        p_smtp_password,
        v_secret_name,
        'Encrypted Gmail SMTP password'
      );
      v_secret_id := v_existing_secret_id;
    end if;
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
