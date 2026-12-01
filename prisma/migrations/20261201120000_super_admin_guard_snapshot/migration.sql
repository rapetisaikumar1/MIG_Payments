-- Make the "last active Super Admin" guard hold under REPEATABLE READ / SERIALIZABLE too.
--
-- 20261201000000_serialize_super_admin_guard serialises the deferred check with an advisory
-- lock and relies on READ COMMITTED taking a fresh snapshot after the lock. Under REPEATABLE
-- READ the snapshot is the one taken at the transaction's first statement, so two
-- transactions that each deactivate one of the last two Super Admins (snapshot taken before
-- the other committed) both still see the other Super Admin as active and both commit,
-- leaving none. The app uses READ COMMITTED, but direct SQL or a future code path may not.
--
-- Fix: outside READ COMMITTED, lock the remaining active Super Admin rows (FOR SHARE). A row
-- that a concurrent, already committed transaction changed after this snapshot cannot be
-- locked under REPEATABLE READ/SERIALIZABLE: PostgreSQL raises a serialization failure
-- (40001) and the transaction rolls back. READ COMMITTED behaviour is unchanged.
CREATE OR REPLACE FUNCTION "mig_guard_last_super_admin"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD."active"
     AND EXISTS (SELECT 1 FROM "Role" WHERE "id" = OLD."roleId" AND "key" = 'SUPER_ADMIN') THEN
    PERFORM pg_advisory_xact_lock(hashtext('mig_guard_last_super_admin'));
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      PERFORM 1 FROM "User" u JOIN "Role" r ON r."id" = u."roleId"
      WHERE r."key" = 'SUPER_ADMIN' AND u."active"
      FOR SHARE OF u;
    END IF;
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
