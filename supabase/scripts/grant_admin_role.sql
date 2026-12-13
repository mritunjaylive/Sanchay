UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
WHERE email = 'your-email@example.com';

SELECT id, email, raw_app_meta_data
FROM auth.users
WHERE email = 'your-email@example.com';