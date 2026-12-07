import { describe, expect, it } from "vitest";
import { linkTarget, plausibleEmail, plausiblePhone, plausibleUrl } from "./linkValues";

// The same cases as `texts_become_addresses_and_phone_numbers_where_they_look_like_them` in the core.
describe("addresses and phone numbers (DB-11)", () => {
  it("know a web address by its scheme or its domain", () => {
    expect(plausibleUrl(" https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1");
    expect(plausibleUrl("example.com")).toBe("example.com");
    expect(plausibleUrl("www.müller.de:8080/seite")).toBe("www.müller.de:8080/seite");
    expect(plausibleUrl("mailto:a@b.de")).toBe("mailto:a@b.de");
    for (const no of [
      "12.5",
      "z.B.",
      "a b.de",
      "name@example.com",
      "javascript:alert(1)",
      "localhost",
    ]) {
      expect(plausibleUrl(no), no).toBeNull();
    }
  });

  it("know an e-mail address and leave out mailto:", () => {
    expect(plausibleEmail("Max.Muster+info@example.co.uk")).toBe("Max.Muster+info@example.co.uk");
    expect(plausibleEmail("MAILTO:a@b.de")).toBe("a@b.de");
    for (const no of ["a@b", "@b.de", "a@@b.de", "a b@c.de", "a@b.de?subject=x", "a,b@c.de"]) {
      expect(plausibleEmail(no), no).toBeNull();
    }
  });

  it("know a phone number with its separators and leave out tel:", () => {
    expect(plausiblePhone("+49 (0)30 123-45/67")).toBe("+49 (0)30 123-45/67");
    expect(plausiblePhone("tel:110")).toBe("110");
    expect(plausiblePhone("(+41) 44 123")).toBe("(+41) 44 123");
    for (const no of ["12", "030 123 Büro", "49+30", "1,5"]) {
      expect(plausiblePhone(no), no).toBeNull();
    }
  });

  it("open with the link the system understands, and only what may leave the app", () => {
    expect(linkTarget("url", "example.com/laden")).toBe("https://example.com/laden");
    expect(linkTarget("url", "example.com:8080")).toBe("https://example.com:8080");
    expect(linkTarget("url", "http://example.com")).toBe("http://example.com");
    expect(linkTarget("url", "ftp://example.com/datei")).toBeNull();
    expect(linkTarget("url", "file:///etc/passwd")).toBeNull();
    expect(linkTarget("url", "kein Link")).toBeNull();
    expect(linkTarget("email", "mailto:laden@example.com")).toBe("mailto:laden@example.com");
    expect(linkTarget("email", "laden@example.com?body=x")).toBeNull();
    expect(linkTarget("phone", "030 123 45-67")).toBe("tel:0301234567");
    expect(linkTarget("phone", "+49 (0)30 1234567")).toBe("tel:+49301234567");
    expect(linkTarget("phone", "(+41) 44 123")).toBe("tel:+4144123");
    expect(linkTarget("phone", "")).toBeNull();
  });
});
