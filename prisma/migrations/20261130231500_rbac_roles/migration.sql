-- Role-based access control: roles become rows with editable permission lists.
--
-- Replaces the fixed enum column "User"."role" with "User"."roleId" -> "Role"."id".
-- Every existing user keeps exactly the access they had:
--   ADMIN            -> Super Admin   (every permission, computed in code)
--   ACCOUNTS_MANAGER -> Admin         (the old manager permission set)
--   ACCOUNTS_STAFF   -> Accounts Staff
--   VIEWER           -> Viewer
-- The whole migration runs in one transaction, so it either converts every row or none.

-- ---------------------------------------------------------------------------
-- 1. Roles table
-- ---------------------------------------------------------------------------

-- The old enum TYPE is called "Role". Creating a table named "Role" also creates a
-- composite type of the same name, so move the enum out of the way first.
ALTER TYPE "Role" RENAME TO "LegacyRole";

CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Role_key_key" ON "Role"("key");
CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");

-- Hand-written (Prisma cannot model these, and `migrate diff` ignores them):
-- role names are unique regardless of case, and the permission list is never NULL.
CREATE UNIQUE INDEX "Role_name_lower_key" ON "Role"(lower("name"));
ALTER TABLE "Role" ADD CONSTRAINT "Role_permissions_not_null" CHECK ("permissions" IS NOT NULL);
ALTER TABLE "Role" ADD CONSTRAINT "Role_name_check" CHECK (length(btrim("name")) > 0);

-- System roles with fixed ids. The defaults reproduce the previous fixed matrix exactly.
-- Super Admin's stored list is informational: the application always grants it every
-- permission, including ones added in future releases.
INSERT INTO "Role" ("id", "key", "name", "description", "permissions", "isSystem", "createdAt", "updatedAt") VALUES
  ('role_super_admin', 'SUPER_ADMIN', 'Super Admin',
   'Complete access, including user and role management.',
   ARRAY['dashboard:view','consultant:view','consultant:create','consultant:edit','consultant:archive',
         'plan:create','plan:edit','plan:delete','plan:close','plan:reopen',
         'payment:record','payment:verify','payment:verify_own',
         'report:view','report:export','audit:view',
         'user:view','user:manage','role:view','role:manage','sync:run']::TEXT[],
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_admin', 'ADMIN', 'Admin',
   'Manages day-to-day operations within assigned permissions.',
   ARRAY['dashboard:view','consultant:view','consultant:create','consultant:edit','consultant:archive',
         'plan:create','plan:edit','plan:delete','plan:close',
         'payment:record','payment:verify',
         'report:view','report:export','audit:view','sync:run']::TEXT[],
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_accounts_staff', 'ACCOUNTS_STAFF', 'Accounts Staff',
   'Records payments and attaches proof. Cannot confirm payments or change plans.',
   ARRAY['dashboard:view','consultant:view','payment:record','report:view','report:export']::TEXT[],
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_viewer', 'VIEWER', 'Viewer',
   'Read-only access to authorized modules.',
   ARRAY['dashboard:view','consultant:view','report:view','report:export']::TEXT[],
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- ---------------------------------------------------------------------------
-- 2. Users: enum role -> roleId, plus session/account columns
-- ---------------------------------------------------------------------------

ALTER TABLE "User"
ADD COLUMN     "roleId" TEXT,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

UPDATE "User" SET "roleId" = CASE "role"::TEXT
  WHEN 'ADMIN' THEN 'role_super_admin'
  WHEN 'ACCOUNTS_MANAGER' THEN 'role_admin'
  WHEN 'ACCOUNTS_STAFF' THEN 'role_accounts_staff'
  WHEN 'VIEWER' THEN 'role_viewer'
END;

-- Fails (and rolls the whole migration back) if any user was not mapped.
ALTER TABLE "User" ALTER COLUMN "roleId" SET NOT NULL;
ALTER TABLE "User" DROP COLUMN "role";
DROP TYPE "LegacyRole";

CREATE INDEX "User_roleId_idx" ON "User"("roleId");
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Accounts are created directly now (no invitations): invitedById -> createdById.
-- Renamed in place so the value is kept; constraint/index get Prisma's default names.
ALTER TABLE "User" RENAME COLUMN "invitedById" TO "createdById";
ALTER TABLE "User" RENAME CONSTRAINT "User_invitedById_fkey" TO "User_createdById_fkey";
ALTER INDEX "User_invitedById_idx" RENAME TO "User_createdById_idx";

-- ---------------------------------------------------------------------------
-- 3. Database-level guards (hand-written; Prisma does not model triggers)
-- ---------------------------------------------------------------------------

-- There must always be at least one active Super Admin. A deferred constraint trigger
-- checks at COMMIT, so a transaction may promote a replacement and then demote the old
-- one in either order, but can never leave zero, whatever code or SQL issued it.
CREATE FUNCTION "mig_guard_last_super_admin"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD."active"
     AND EXISTS (SELECT 1 FROM "Role" WHERE "id" = OLD."roleId" AND "key" = 'SUPER_ADMIN')
     AND NOT EXISTS (
       SELECT 1 FROM "User" u JOIN "Role" r ON r."id" = u."roleId"
       WHERE r."key" = 'SUPER_ADMIN' AND u."active"
     ) THEN
    RAISE EXCEPTION 'MIG_LAST_SUPER_ADMIN: at least one active Super Admin must remain'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "User_keep_one_super_admin"
AFTER UPDATE OF "roleId", "active" OR DELETE ON "User"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "mig_guard_last_super_admin"();

-- System roles cannot be deleted, and no role can gain, lose or change a system key.
CREATE FUNCTION "mig_guard_system_roles"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isSystem" OR OLD."key" IS NOT NULL THEN
      RAISE EXCEPTION 'MIG_SYSTEM_ROLE: system role "%" cannot be deleted', OLD."name"
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."key" IS DISTINCT FROM OLD."key" OR NEW."isSystem" IS DISTINCT FROM OLD."isSystem" THEN
    RAISE EXCEPTION 'MIG_SYSTEM_ROLE: the key and system flag of role "%" cannot be changed', OLD."name"
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Role_protect_system_roles"
BEFORE UPDATE OR DELETE ON "Role"
FOR EACH ROW EXECUTE FUNCTION "mig_guard_system_roles"();

-- ---------------------------------------------------------------------------
-- 4. Supabase Data API lock-out (same model as 20261130143614_supabase_hardening)
-- ---------------------------------------------------------------------------
--
-- Why there are no per-user RLS policies: this app does not use Supabase Auth, so
-- requests never carry a Supabase JWT and auth.uid() would always be NULL. Users sign
-- in with the app's own bcrypt + HS256 session cookie, and the Next.js server is the
-- only database client (Prisma, connecting as the table owner, which bypasses RLS).
-- Permission checks therefore live in the server (src/lib/permissions.ts + services),
-- backed by the triggers above for the invariants that must hold even against buggy
-- code or direct SQL. The Data API roles (anon, authenticated) get RLS with no policies
-- and no privileges at all: deny everything.
ALTER TABLE "Role" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_last_super_admin"() FROM PUBLIC';
  EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_system_roles"() FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "Role" FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_last_super_admin"() FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION "mig_guard_system_roles"() FROM anon, authenticated';
  END IF;
END
$$;
