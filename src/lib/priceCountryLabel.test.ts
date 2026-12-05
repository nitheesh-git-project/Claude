import { describe, expect, it } from "vitest";
import { priceCountryLabel, WRONG_COUNTRY_HREF } from "./priceCountryLabel";

describe("priceCountryLabel", () => {
  it("names India and rupees by default", () => {
    expect(priceCountryLabel(null, null).text).toBe("Price for India (INR)");
    expect(priceCountryLabel("IN", "INR").text).toBe("Price for India (INR)");
  });

  it("names a listed country and its own currency", () => {
    expect(priceCountryLabel("US", "USD")).toEqual({ text: "Price for United States (USD)", country: "US", currency: "USD" });
    expect(priceCountryLabel("gb", "GBP").text).toBe("Price for United Kingdom (GBP)");
  });

  it("says rupees for a country that is not priced locally", () => {
    expect(priceCountryLabel("FR", null).text).toBe("Price for France (INR)");
    expect(priceCountryLabel("ZZ", null).text).toBe("Price for ZZ (INR)");
  });

  it("sends a wrong country to the profile page, where the gated phone change lives", () => {
    expect(WRONG_COUNTRY_HREF).toBe("/patient/dashboard/profile");
  });
});
