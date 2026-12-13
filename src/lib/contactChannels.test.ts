import { describe, expect, it } from "vitest";
import { contactChannels } from "./contactChannels";

describe("contactChannels", () => {
  it("lists WhatsApp, a call and email, in that order, with working links", () => {
    const channels = contactChannels({
      whatsappNumber: "+91 82772 04388",
      contactPhone: "+91 82772 04388",
      contactEmail: "hello@moverestorephysio.com",
    });
    expect(channels.map((c) => c.key)).toEqual(["whatsapp", "call", "email"]);
    expect(channels[0].href).toMatch(/^https:\/\/wa\.me\/918277204388\?text=/);
    expect(channels[1].href).toBe("tel:+918277204388");
    expect(channels[2].href).toBe("mailto:hello@moverestorephysio.com");
  });

  it("drops the shipped placeholders and blanks rather than offering a dead link", () => {
    const channels = contactChannels({
      whatsappNumber: "+91 XXXXX XXXXX",
      contactPhone: "",
      contactEmail: "hello@moverestorephysio.com",
    });
    expect(channels.map((c) => c.key)).toEqual(["email"]);
    expect(contactChannels({})).toEqual([]);
  });

  it("only WhatsApp leaves the site in a new tab", () => {
    const channels = contactChannels({
      whatsappNumber: "+91 82772 04388",
      contactPhone: "+91 82772 04388",
      contactEmail: "a@b.co",
    });
    expect(channels.filter((c) => c.newTab).map((c) => c.key)).toEqual(["whatsapp"]);
  });
});
