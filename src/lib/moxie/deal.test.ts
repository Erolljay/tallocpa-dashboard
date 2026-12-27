import { describe, expect, it } from "vitest";
import { isHandoffStage, opportunityIdFromEvent, servicesOf, wonDeal, MOXIE_SERVICES_FIELD } from "./deal";

const TAX = "e113ad24-3b6b-4ef1-842f-56ecef089e2c";
const ONBOARDING = "a0d237ab-cb1a-49ed-aa40-b4345945ae51";
const COMPLETE = "6c2c101c-9e37-4eb7-ad52-1101778e687a";

describe("Moxie deals", () => {
  it("finds the deal id wherever the event puts it, and nothing odd", () => {
    expect(opportunityIdFromEvent({ id: "6b28ccf6ff425ee4d26168eb" })).toBe("6b28ccf6ff425ee4d26168eb");
    expect(opportunityIdFromEvent({ opportunity: { id: "abc123def" } })).toBe("abc123def");
    expect(opportunityIdFromEvent({ data: { id: "abc123def" } })).toBe("abc123def");
    expect(opportunityIdFromEvent({ id: "../../x?y" })).toBeNull();
    expect(opportunityIdFromEvent(null)).toBeNull();
  });

  it("hands over only from the won client stages, not from Complete", () => {
    expect(isHandoffStage(TAX)).toBe(true);
    expect(isHandoffStage(ONBOARDING)).toBe(true);
    expect(isHandoffStage(COMPLETE)).toBe(false);
    expect(isHandoffStage(null)).toBe(false);
  });

  it("takes the services from the stage and the deal's services field", () => {
    expect(servicesOf({ id: "a", statusId: TAX })).toEqual(["tax_compliance"]);
    expect(servicesOf({ id: "a", statusId: ONBOARDING, customValues: [{ fieldId: MOXIE_SERVICES_FIELD, value: ["Bookkeeping", "Audit"] }] })).toEqual(["bookkeeping"]);
    expect(servicesOf({ id: "a", statusId: ONBOARDING })).toEqual(["tax_compliance"]);
  });

  it("reads the client, its main contact and the monthly retainer", () => {
    const deal = wonDeal(
      { id: "opp1", name: "Maridan Industries, Inc / Tax compliance", value: 5500, statusId: TAX, clientId: "c1", wonOn: "2026-12-21T03:00:00Z" },
      { id: "c1", name: "Maridan Industries, Inc", contacts: [{ firstName: "A", lastName: "B", email: "" }, { firstName: "Eldred", lastName: "Sollesta", email: "e@example.com", defaultContact: true }] },
    );
    expect(deal).toMatchObject({
      opportunity_id: "opp1", moxie_client_id: "c1", business_name: "Maridan Industries, Inc", contact_name: "Eldred Sollesta",
      email: "e@example.com", services: ["tax_compliance"], monthly_retainer: 5500, won_on: "2026-12-21",
    });
  });
});
