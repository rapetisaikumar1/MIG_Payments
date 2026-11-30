-- Make the "last active Super Admin" guard safe under concurrency.
--
-- The deferred constraint trigger from 20261130231500_rbac_roles runs at COMMIT and asks
-- "is any other Super Admin still active?". Two transactions that each deactivate (or
-- demote / delete) a different one of the last two Super Admins run that check at the
-- same time; each still sees the other's Super Admin as active (not yet committed), both
-- pass, both commit, and no active Super Admin remains.
--
-- Fix: the check first takes a transaction-scoped advisory lock, so concurrent checks run
-- one after another. The lock is held until COMMIT/ROLLBACK, and under READ COMMITTED (the
-- isolation level Prisma and psql use) the following query takes a fresh snapshot, so the
-- second transaction sees the first one's committed change and is rejected. The lock is
-- only taken when the changed row was an active Super Admin, so other writes never wait.
CREATE OR REPLACE FUNCTION "mig_guard_last_super_admin"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD."active"
     AND EXISTS (SELECT 1 FROM "Role" WHERE "id" = OLD."roleId" AND "key" = 'SUPER_ADMIN') THEN
    PERFORM pg_advisory_xact_lock(hashtext('mig_guard_last_super_admin'));
    IF NOT EXISTS (
       SELECT 1 FROM "User" u JOIN "Role" r ON r."id" = u."roleId"
       WHERE r."key" = 'SUPER_ADMIN' AND u."active"
     ) THEN
      RAISE EXCEPTION 'MIG_LAST_SUPER_ADMIN: at least one active Super Admin must remain'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

-- CREATE OR REPLACE keeps the existing ACL, but restate it in case it was ever widened.
DO $$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_last_super_admin"() FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_last_super_admin"() FROM anon, authenticated';
  END IF;
END
$$;
