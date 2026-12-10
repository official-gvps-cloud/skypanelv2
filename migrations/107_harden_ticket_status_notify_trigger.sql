-- Migration 107: Harden notify_ticket_status_change against NULL organization_id
--
-- Background: admin create-on-behalf (POST /api/support/tickets) can insert a
-- support_ticket with organization_id = NULL when the admin carries no org
-- context (req.body.organizationId || user.organizationId both undefined).
-- The original trigger (migration 001) ran:
--     PERFORM pg_notify('org_tickets_' || NEW.organization_id::text, payload::text);
-- which collapsed to pg_notify(NULL, payload) on a NULL org_id, raised an
-- exception, rolled the UPDATE back, and surfaced as a 500 on
-- PATCH /api/admin/tickets/:id/status. This redefines the function to skip the
-- org-scoped notification when organization_id IS NULL while preserving the
-- per-ticket channel for all updates. CREATE OR REPLACE FUNCTION is idempotent
-- and append-only safe.

CREATE OR REPLACE FUNCTION notify_ticket_status_change()
RETURNS TRIGGER AS $$
DECLARE
    payload JSON;
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        payload := json_build_object(
            'type', 'ticket_status_change',
            'ticket_id', NEW.id,
            'organization_id', NEW.organization_id,
            'old_status', OLD.status,
            'new_status', NEW.status,
            'updated_at', NEW.updated_at
        );

        -- Per-ticket channel is always safe (NEW.id is NOT NULL).
        PERFORM pg_notify('ticket_' || NEW.id::text, payload::text);

        -- Org-scoped channel only when the ticket actually belongs to an org.
        -- Previously this concatenated NULL into the channel name and raised.
        IF NEW.organization_id IS NOT NULL THEN
            PERFORM pg_notify('org_tickets_' || NEW.organization_id::text, payload::text);
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION notify_ticket_status_change() IS
'Harden against NULL organization_id: skip the org-scoped pg_notify when the ticket has no org (admin create-on-behalf without org context) so status updates no longer 500. Per-ticket channel still fires.';
