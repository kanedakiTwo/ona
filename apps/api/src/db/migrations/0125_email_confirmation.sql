-- Correo comprobado (specs/auth.md). DEFAULT now() fills every existing account:
-- the accounts from before the change count as confirmed. Only POST /register writes null.
ALTER TABLE "users" ADD COLUMN "email_confirmed_at" timestamp with time zone DEFAULT now();
