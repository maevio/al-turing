import { expect, type Locator, type Page, test } from "@playwright/test";

// The calculator (M24, D-113): arithmetic with a keypad and a history, number systems, IPv4 with
// subnetting and VLSM, IPv6 and data units, opened from the quick access like the other views.

const view = (page: Page) => page.getByRole("region", { name: "Rechner" });
const tab = (page: Page, name: string) => view(page).getByRole("tab", { name, exact: true });
const panel = (page: Page) => view(page).getByRole("tabpanel");

/** The value shown next to a label in a result list. */
const value = (scope: Locator, label: string) =>
  scope.locator(`div:has(> dt:text-is("${label}")) > dd`).first();

async function openCalculator(page: Page) {
  await page.getByRole("button", { name: "Rechner", exact: true }).click();
  await expect(view(page).getByRole("heading", { level: 1, name: "Rechner" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.collapsed");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M24 calculates while typing, keeps results and reuses the last one", async ({ page }) => {
  await openCalculator(page);
  const line = view(page).getByRole("textbox", { name: "Rechnung" });
  const result = view(page).getByTestId("calculator-result");

  await line.fill("(12,5 + 7) × 3");
  await expect(result).toHaveText("= 58,5");
  await line.fill("0xF0 and 0x3C");
  await expect(result).toHaveText("= 48");
  await line.fill("1 / 0");
  await expect(result).toHaveText("Division durch null");

  await line.fill("2^10");
  await line.press("Enter");
  await expect(line).toHaveValue("");
  const history = view(page).getByRole("region", { name: "Verlauf" });
  await expect(history).toContainText("2^10");
  await expect(history).toContainText("= 1.024");

  // The keypad writes where the cursor stands; "=" keeps the result too.
  const keypad = view(page).getByRole("group", { name: "Tastenfeld" });
  await keypad.getByRole("button", { name: "ans" }).click();
  await keypad.getByRole("button", { name: "÷" }).click();
  await keypad.getByRole("button", { name: "4" }).click();
  await expect(line).toHaveValue("ans÷4");
  await expect(result).toHaveText("= 256");
  await keypad.getByRole("button", { name: "Ergebnis übernehmen" }).click();
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("listitem").first()).toContainText("= 256");
});

test("M24 shows a number in all systems and its bit pattern in a register", async ({ page }) => {
  await openCalculator(page);
  await tab(page, "Zahlensysteme").click();
  await panel(page).getByRole("textbox", { name: "Zahl" }).fill("0xFF");
  await expect(value(panel(page), "Binär")).toHaveText("1111 1111");
  await expect(value(panel(page), "Dezimal")).toHaveText("255");
  await expect(value(panel(page), "Oktal")).toHaveText("377");

  await panel(page).getByRole("textbox", { name: "Zahl" }).fill("-1");
  await expect(value(panel(page), "Bitmuster (8 Bit)")).toHaveText("1111 1111");
  await expect(value(panel(page), "Ohne Vorzeichen gelesen")).toHaveText("255");
  await panel(page).getByText("16 Bit", { exact: true }).click();
  await expect(value(panel(page), "Hex (16 Bit)")).toHaveText("FFFF");
});

test("M24 computes an IPv4 network and tells whether an address lies in it", async ({ page }) => {
  await openCalculator(page);
  await tab(page, "IPv4").click();
  await panel(page)
    .getByRole("textbox", { name: "Adresse mit Präfix oder Maske" })
    .fill("192.168.10.37/26");
  await expect(value(panel(page), "Netz")).toHaveText("192.168.10.0/26");
  await expect(value(panel(page), "Broadcast")).toHaveText("192.168.10.63");
  await expect(value(panel(page), "Erster Host")).toHaveText("192.168.10.1");
  await expect(value(panel(page), "Letzter Host")).toHaveText("192.168.10.62");
  await expect(value(panel(page), "Hosts")).toHaveText("62");
  await expect(value(panel(page), "Subnetzmaske")).toHaveText("255.255.255.192");
  await expect(value(panel(page), "Art")).toHaveText("Privat (RFC 1918)");

  await panel(page).getByRole("textbox", { name: "Adresse", exact: true }).fill("192.168.10.64");
  await expect(panel(page).getByTestId("calculator-contains")).toHaveText(
    "Nein, sie liegt nicht in 192.168.10.0/26.",
  );

  // A mask instead of a prefix gives the same network.
  await panel(page)
    .getByRole("textbox", { name: "Adresse mit Präfix oder Maske" })
    .fill("192.168.10.37 255.255.255.192");
  await expect(value(panel(page), "Präfix")).toHaveText("/26");
});

test("M24 splits networks into subnets and allocates VLSM needs", async ({ page }) => {
  await openCalculator(page);
  await tab(page, "Subnetting").click();
  const split = panel(page).getByRole("region", { name: "In gleich große Subnetze teilen" });
  await split.getByRole("textbox", { name: "Netz", exact: true }).fill("192.168.1.0/24");
  await split.getByRole("textbox", { name: "Subnetze (mindestens)" }).fill("5");
  await expect(split.getByTestId("calculator-split")).toHaveText(
    "8 Subnetze mit /27 (255.255.255.224), je 30 Hosts",
  );
  await expect(split.getByRole("row")).toHaveCount(9);

  const vlsm = panel(page).getByRole("region", { name: "VLSM: Subnetze nach Bedarf" });
  await vlsm.getByRole("textbox", { name: "Netz", exact: true }).fill("192.168.0.0/24");
  await vlsm.getByRole("textbox", { name: "Bedarf" }).fill("WAN 2\nVertrieb 50\nTechnik 25");
  const rows = vlsm.getByTestId("calculator-vlsm").getByRole("row");
  await expect(rows.nth(1)).toContainText("Vertrieb");
  await expect(rows.nth(1)).toContainText("192.168.0.0/26");
  await expect(rows.nth(2)).toContainText("192.168.0.64/27");
  await expect(rows.nth(3)).toContainText("192.168.0.96/30");

  const summary = panel(page).getByRole("region", { name: "Netze zusammenfassen (Supernetting)" });
  await summary
    .getByRole("textbox")
    .fill("172.16.4.0/24\n172.16.5.0/24\n172.16.6.0/24\n172.16.7.0/24");
  await expect(summary.getByTestId("calculator-summary")).toContainText("172.16.4.0/22");
  await expect(summary.getByTestId("calculator-summary")).toContainText("genau diese Netze");
});

test("M24 shortens IPv6 addresses and builds the interface ID from a MAC", async ({ page }) => {
  await openCalculator(page);
  await tab(page, "IPv6").click();
  await panel(page)
    .getByRole("textbox", { name: "Adresse mit Präfix" })
    .fill("2001:0db8:abcd:0012:0000:0000:0000:0001/64");
  await expect(value(panel(page), "Gekürzt (RFC 5952)")).toHaveText("2001:db8:abcd:12::1");
  await expect(value(panel(page), "Netz")).toHaveText("2001:db8:abcd:12::/64");
  await expect(value(panel(page), "Adressen gesamt")).toHaveText("18.446.744.073.709.551.616");

  await panel(page).getByRole("textbox", { name: "MAC-Adresse" }).fill("00:1A:2B:3C:4D:5E");
  await expect(value(panel(page), "Interface-ID")).toHaveText("21a:2bff:fe3c:4d5e");
  await expect(value(panel(page), "Mit dem /64 von oben")).toHaveText(
    "2001:db8:abcd:12:21a:2bff:fe3c:4d5e",
  );
});

test("M24 converts data units, computes a transfer and remembers the tab", async ({ page }) => {
  await openCalculator(page);
  await tab(page, "Einheiten").click();
  await panel(page).getByRole("textbox", { name: "Menge" }).fill("1");
  await expect(value(panel(page), "MB")).toHaveText("1.000");
  await expect(value(panel(page), "Mbit")).toHaveText("8.000");
  await panel(page).getByRole("textbox", { name: "Bandbreite" }).fill("100");
  await expect(panel(page).getByTestId("calculator-transfer")).toHaveText("Dauer: 1 min 20 s");

  await page.reload();
  await openCalculator(page);
  await expect(tab(page, "Einheiten")).toHaveAttribute("aria-selected", "true");
});
