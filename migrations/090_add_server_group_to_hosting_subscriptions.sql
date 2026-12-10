-- Migration 090: Add server_group_id to hosting_subscriptions
--
-- Context:
-- Enhance places each website into a "server group" (surfaced to customers as
-- a "region"). At purchase time SkyPanelV2 sends an optional serverGroupId on
-- the create-website call when the plan allows selection; otherwise Enhance
-- applies its own layered defaults (plan.defaultServerGroupId ->
-- serverGroupIds -> generic placement). See repo-docs/enhance-integration.md
-- and the NewWebsite/Website schemas in repo-docs/enhance-oas3-api.yaml.
--
-- Until now the chosen/effective placement was never recorded in SkyPanelV2's
-- own tables — it lived only inside Enhance. This column snapshots the
-- serverGroupId that SkyPanelV2 sent to Enhance (or null when none was sent,
-- meaning Enhance placed the site via its own defaults) so the customer/admin
-- UI can show where each site lives without a live Enhance lookup.
--
-- The column is nullable and intentionally unindexed: hosting subscription
-- queries are org-scoped (idx_hosting_subscriptions_org_id), never
-- group-scoped. Historical rows are left NULL — that correctly reflects that
-- those sites were placed by Enhance's defaults rather than an explicit
-- SkyPanelV2 selection.
--
-- No ROW LEVEL SECURITY is added here. Migration 089 removed RLS from these
-- tables for backup compatibility; do not reintroduce it.

ALTER TABLE hosting_subscriptions
  ADD COLUMN IF NOT EXISTS server_group_id varchar(255);
