-- «Tu semana tipo», 2026-12-15: the households that never answered the time
-- question (signed up before it existed) and so cooked with no limit get «Lo
-- mínimo», the answer the sign-up comes marked with: 20 minutes of the cook's
-- own work Monday to Friday, the weekend with no limit («sin prisa»), as the
-- sign-up's two time questions store it. Only users
-- with no `time_available` at all: an answer, even «Sin prisa» (`{}`), stays;
-- «Rapidez» / «Cocino poco» keep their ≤ 30 min in total Monday to Friday
-- (`weekTimeBudgets`). Menus already made are not touched.
INSERT INTO "user_memories" ("user_id", "key", "value", "source", "confidence")
SELECT u."id", 'time_available', '{"lunes":{"activo":20},"martes":{"activo":20},"miercoles":{"activo":20},"jueves":{"activo":20},"viernes":{"activo":20}}'::jsonb, 'onboarding', 1
FROM "users" u
WHERE u."onboarding_done" = true
  AND u."priority" IS DISTINCT FROM 'quick'
  AND u."cooking_freq" IS DISTINCT FROM 'rarely'
  AND NOT EXISTS (SELECT 1 FROM "user_memories" m WHERE m."user_id" = u."id" AND m."key" = 'time_available')
ON CONFLICT ("user_id", "key") DO NOTHING;
