-- Migration 089: Remove ROW LEVEL SECURITY for backup compatibility
--
-- Context:
-- Migrations 001, 048, 057, and 064 enabled ROW LEVEL SECURITY on 10 tables
-- and created 30 policies gated on the session GUCs:
--   app.current_org_id, app.current_user_id, app.current_user_is_admin
--
-- Those GUCs are set in exactly one place in the app
-- (api/routes/apiKeys/middleware.ts sets app.current_user_id only); the
-- org/admin GUCs are never set anywhere. The app connects as the table OWNER,
-- and PostgreSQL table owners bypass RLS by default (no FORCE ROW LEVEL
-- SECURITY was used), so at runtime RLS is effectively dead code — org
-- isolation is enforced at the application layer via requireOrganization /
-- checkOrganizationMembership.
--
-- The problem: roles OTHER than the table owner are subject to the policies.
-- On hosting providers where the app user IS the table owner (Railway,
-- Supabase, Neon, local dev), nothing else ever reads the DB, so RLS is
-- invisible. On Enhance, however, the platform's website backup routine runs
-- pg_dump as a different role (the website's reciprocal PostgreSQL role /
-- postgres) which is NOT the owner of these tables. RLS is then enforced
-- against pg_dump, producing filtered or empty result sets
-- (user_api_keys and hosting_plans get zero rows; the rest survive only
-- because their policies fall back to "allow all" when the GUC is unset).
-- The backup job therefore fails or silently produces an incomplete dump,
-- and restore breaks — while the live app keeps working because it connects
-- as the owner.
--
-- Fix: drop every policy created by 001/048/057/064 and disable RLS on the
-- affected tables. This restores Enhance backup compatibility with zero
-- application behavior change (RLS was never actually enforced at runtime).
--
-- Idempotent: every statement uses IF EXISTS, so this is safe to re-run and
-- safe to apply on databases where some policies were already removed.
--
-- Reversible: re-enabling RLS is a future migration away if the app ever
-- starts setting the org/admin GUCs and wants defense-in-depth again.

-- ============================================================
-- user_api_keys (RLS enabled in 001_initial_schema.sql)
-- ============================================================
DROP POLICY IF EXISTS "Users can manage their own API keys" ON user_api_keys;
ALTER TABLE user_api_keys DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- organization_egress_billing_cycles (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org billing cycles" ON organization_egress_billing_cycles;
DROP POLICY IF EXISTS "Admin can insert billing cycles" ON organization_egress_billing_cycles;
DROP POLICY IF EXISTS "Admin can update billing cycles" ON organization_egress_billing_cycles;
DROP POLICY IF EXISTS "Admin can delete billing cycles" ON organization_egress_billing_cycles;
ALTER TABLE organization_egress_billing_cycles DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- organization_egress_billing_allocations (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org billing allocations" ON organization_egress_billing_allocations;
DROP POLICY IF EXISTS "Admin can insert billing allocations" ON organization_egress_billing_allocations;
DROP POLICY IF EXISTS "Admin can update billing allocations" ON organization_egress_billing_allocations;
DROP POLICY IF EXISTS "Admin can delete billing allocations" ON organization_egress_billing_allocations;
ALTER TABLE organization_egress_billing_allocations DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- wallets (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org wallet" ON wallets;
DROP POLICY IF EXISTS "Admin or billing manager can update wallet" ON wallets;
ALTER TABLE wallets DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- payment_transactions (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org transactions" ON payment_transactions;
DROP POLICY IF EXISTS "Admin can insert transactions" ON payment_transactions;
DROP POLICY IF EXISTS "No updates to transactions" ON payment_transactions;
DROP POLICY IF EXISTS "Admin can delete transactions" ON payment_transactions;
ALTER TABLE payment_transactions DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- billing_invoices (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org invoices" ON billing_invoices;
DROP POLICY IF EXISTS "Admin can insert invoices" ON billing_invoices;
DROP POLICY IF EXISTS "No updates to invoices" ON billing_invoices;
DROP POLICY IF EXISTS "Admin can delete invoices" ON billing_invoices;
ALTER TABLE billing_invoices DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- organization_egress_credits (RLS enabled in 048)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org egress credits" ON organization_egress_credits;
DROP POLICY IF EXISTS "Admin can manage egress credits" ON organization_egress_credits;
ALTER TABLE organization_egress_credits DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- hosting_subscriptions (RLS enabled in 057)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org hosting subscriptions" ON hosting_subscriptions;
DROP POLICY IF EXISTS "Admin can insert hosting subscriptions" ON hosting_subscriptions;
DROP POLICY IF EXISTS "Admin can update hosting subscriptions" ON hosting_subscriptions;
DROP POLICY IF EXISTS "Admin can delete hosting subscriptions" ON hosting_subscriptions;
ALTER TABLE hosting_subscriptions DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- hosting_plans (RLS enabled in 057)
-- ============================================================
DROP POLICY IF EXISTS "Users can view active hosting plans" ON hosting_plans;
DROP POLICY IF EXISTS "Admin can manage hosting plans" ON hosting_plans;
ALTER TABLE hosting_plans DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- hosting_wallets (RLS enabled in 064)
-- ============================================================
DROP POLICY IF EXISTS "Users can view org hosting wallet" ON hosting_wallets;
DROP POLICY IF EXISTS "Admin can insert hosting wallet" ON hosting_wallets;
DROP POLICY IF EXISTS "Admin or billing manager can update hosting wallet" ON hosting_wallets;
ALTER TABLE hosting_wallets DISABLE ROW LEVEL SECURITY;
