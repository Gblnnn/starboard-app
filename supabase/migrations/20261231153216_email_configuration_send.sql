create or replace function public.get_email_configuration(p_id text)
returns jsonb
language sql
security definer
set search_path = public, vault, pg_temp
as $$
  select jsonb_build_object(
    'sender_email', c.sender_email,
    'sender_name', c.sender_name,
    'smtp_host', c.smtp_host,
    'smtp_port', c.smtp_port,
    'smtp_secure', c.smtp_secure,
    'smtp_password', s.decrypted_secret,
    'active', c.active
  )
  from public.email_configuration c
  left join vault.decrypted_secrets s
    on s.id = c.smtp_password_secret_id
  where c.id = p_id
    and c.active = true;
$$;

revoke all on function public.get_email_configuration(text) from public;
grant execute on function public.get_email_configuration(text) to service_role;
