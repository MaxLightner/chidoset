-- Old Studio may omit category. Normalize the legacy input in the existing BEFORE trigger.
alter table public.sets alter column category set default 'عمومی';
