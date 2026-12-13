import { describe, expect, it } from "vitest";
import { clinicJsonLd, jsonLdScriptBody, type ClinicFacts } from "./structuredData";

const facts: ClinicFacts = {
  origin: "https://moverestorephysio.com",
  siteName: "MoveRestore Physiotherapy",
  siteDescription: "Physiotherapy by video or at home.",
  contactEmail: "hello@moverestorephysio.com",
  contactPhone: "+91 82772 04388",
  socialProfiles: ["https://instagram.com/moverestore"],
};

function clinicNode(data: Record<string, unknown>) {
  return (data["@graph"] as Record<string, unknown>[]).find((n) => n["@type"] === "Physiotherapy")!;
}

describe("clinicJsonLd", () => {
  it("publishes the clinic as a physiotherapy business with its real contact details", () => {
    const clinic = clinicNode(clinicJsonLd(facts));
    expect(clinic).toMatchObject({
      name: "MoveRestore Physiotherapy",
      url: "https://moverestorephysio.com/",
      email: "hello@moverestorephysio.com",
      telephone: "+918277204388",
      sameAs: ["https://instagram.com/moverestore"],
    });
  });

  it("leaves out placeholders and blanks rather than publishing them", () => {
    const clinic = clinicNode(
      clinicJsonLd({ ...facts, contactPhone: "+91 XXXXX XXXXX", contactEmail: "", socialProfiles: [] })
    );
    expect(clinic).not.toHaveProperty("telephone");
    expect(clinic).not.toHaveProperty("email");
    expect(clinic).not.toHaveProperty("sameAs");
  });

  it("never claims an address, hours or a rating -- none are settings", () => {
    const json = JSON.stringify(clinicJsonLd(facts));
    for (const key of ["address", "openingHours", "aggregateRating", "review", "priceRange"]) {
      expect(json).not.toContain(`"${key}"`);
    }
  });

  it("links the website to the clinic that publishes it", () => {
    const graph = clinicJsonLd(facts)["@graph"] as Record<string, unknown>[];
    const site = graph.find((n) => n["@type"] === "WebSite")!;
    expect(site.publisher).toEqual({ "@id": "https://moverestorephysio.com/#clinic" });
  });
});

describe("jsonLdScriptBody", () => {
  it("cannot be used to close the script tag", () => {
    const body = jsonLdScriptBody(clinicJsonLd({ ...facts, siteName: "</script><script>alert(1)</script>" }));
    expect(body).not.toContain("<");
    expect(JSON.parse(body)["@graph"][0].name).toBe("</script><script>alert(1)</script>");
  });
});
