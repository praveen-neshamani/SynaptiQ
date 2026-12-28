-- =====================================================================
-- AURA Migration 0001: Extensions, Dedicated Schema, Identity & Courses
-- Isolated in schema `aura` to avoid clashes with existing `public`
-- tables (`public.users`, `public.profiles`, archived `partail-build`).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE SCHEMA IF NOT EXISTS aura;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION aura.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Resolves active app user ID for RLS (set transaction-locally by BFF via
-- SET LOCAL app.current_user_id = '<uuid>', or JWT claim `app_user_id`).
CREATE OR REPLACE FUNCTION aura.current_user_id()
RETURNS UUID AS $$
DECLARE
  v_local TEXT;
  v_claim TEXT;
BEGIN
  v_local := NULLIF(current_setting('app.current_user_id', true), '');
  IF v_local IS NOT NULL THEN
    RETURN v_local::UUID;
  END IF;

  v_claim := NULLIF(current_setting('request.jwt.claims', true)::JSONB ->> 'app_user_id', '');
  IF v_claim IS NOT NULL THEN
    RETURN v_claim::UUID;
  END IF;

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- ---------------------------------------------------------------------
-- Identity & Access (NextAuth.js persisted in PostgreSQL)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT NOT NULL,
  email_verified TIMESTAMPTZ,
  display_name   TEXT,
  avatar_url     TEXT,
  password_hash  TEXT,                       -- Argon2id / bcrypt; NEVER exposed via API/RLS
  is_active      BOOLEAN NOT NULL DEFAULT true,
  preferences    JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_aura_users_email_lower
  ON aura.users (lower(email));

CREATE TABLE IF NOT EXISTS aura.roles (
  code        TEXT PRIMARY KEY CHECK (code IN ('student', 'faculty', 'admin')),
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aura.role_assignments (
  user_id     UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  role_code   TEXT NOT NULL REFERENCES aura.roles(code) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_code)
);

CREATE TABLE IF NOT EXISTS aura.identity_mappings (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id             UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL CHECK (provider IN ('credentials', 'google', 'github')),
  provider_account_id TEXT NOT NULL,
  supabase_auth_uid   UUID,                  -- optional explicit link if ever mapped to auth.users
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id)
);

CREATE TABLE IF NOT EXISTS aura.role_audit_log (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  role_code  TEXT NOT NULL,
  action     TEXT NOT NULL CHECK (action IN ('grant', 'revoke')),
  actor_id   UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  reason     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Courses, Memberships & Faculty Scoping
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.courses (
  id           TEXT PRIMARY KEY,             -- e.g. 'dsa-101'
  code         TEXT UNIQUE NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_by   UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.course_memberships (
  course_id   TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  role_code   TEXT NOT NULL CHECK (role_code IN ('student', 'faculty', 'ta')),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dropped', 'completed')),
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, user_id)
);

CREATE TABLE IF NOT EXISTS aura.faculty_assignments (
  course_id   TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  faculty_id  UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  can_edit_curriculum BOOLEAN NOT NULL DEFAULT true,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, faculty_id)
);

DROP TRIGGER IF EXISTS trg_aura_users_updated_at ON aura.users;
CREATE TRIGGER trg_aura_users_updated_at
  BEFORE UPDATE ON aura.users
  FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_courses_updated_at ON aura.courses;
CREATE TRIGGER trg_aura_courses_updated_at
  BEFORE UPDATE ON aura.courses
  FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

-- Helper predicates for RLS (SECURITY DEFINER prevents recursive RLS lookups
-- on aura.role_assignments and aura.faculty_assignments).
CREATE OR REPLACE FUNCTION aura.has_role(p_role TEXT)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM aura.role_assignments ra
    WHERE ra.user_id = aura.current_user_id()
      AND ra.role_code = p_role
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = aura, pg_catalog;

CREATE OR REPLACE FUNCTION aura.is_faculty_for_course(p_course_id TEXT)
RETURNS BOOLEAN AS $$
  SELECT aura.has_role('admin') OR EXISTS (
    SELECT 1 FROM aura.faculty_assignments fa
    WHERE fa.course_id = p_course_id
      AND fa.faculty_id = aura.current_user_id()
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = aura, pg_catalog;

REVOKE ALL ON FUNCTION aura.has_role(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION aura.is_faculty_for_course(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION aura.has_role(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION aura.is_faculty_for_course(TEXT) TO authenticated, service_role;
