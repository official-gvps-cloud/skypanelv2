/**
 * Pins the active-ticket vocabulary shared by list filters and org stats.
 * Org `ticket_count` must use ACTIVE_TICKET_STATUSES so the
 * "Open and active tickets" card never includes resolved/closed rows.
 */
import { describe, expect, it } from "vitest";

import { ACTIVE_TICKET_STATUSES, buildTicketListQuery } from "../../api/lib/ticketFilters.js";
import {
  isTerminalStatus,
  SUPPORT_TICKET_STATUSES,
} from "../../api/lib/ticketLifecycle.js";

describe("ACTIVE_TICKET_STATUSES", () => {
  it("is open + in_progress only", () => {
    expect([...ACTIVE_TICKET_STATUSES]).toEqual(["open", "in_progress"]);
  });

  it("excludes every terminal status", () => {
    for (const status of SUPPORT_TICKET_STATUSES) {
      if (isTerminalStatus(status)) {
        expect(ACTIVE_TICKET_STATUSES).not.toContain(status);
      } else {
        expect(ACTIVE_TICKET_STATUSES).toContain(status);
      }
    }
  });
});

describe("buildTicketListQuery department filter", () => {
  it("filters unassigned departments", () => {
    const result = buildTicketListQuery(
      { department_id: "unassigned" },
      [],
      [],
      { includeAdminFilters: true },
    );
    expect(result.where).toContain("st.department_id IS NULL");
  });

  it("filters a department UUID", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const result = buildTicketListQuery(
      { department_id: id },
      [],
      [],
      { includeAdminFilters: true },
    );
    expect(result.where).toContain("st.department_id = $1");
    expect(result.params).toEqual([id]);
  });

  it("ignores department_id on the customer surface", () => {
    const result = buildTicketListQuery(
      { department_id: "unassigned" },
      ["st.organization_id = $1"],
      ["org-1"],
      { includeAdminFilters: false },
    );
    expect(result.where).not.toContain("department_id");
  });
});
