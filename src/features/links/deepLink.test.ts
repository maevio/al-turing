import { describe, expect, it } from "vitest";
import { buildLink, parseLink } from "./deepLink";

const WORKSPACE = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const PAGE = "0193a1b2-c3d4-7e5f-8a9b-111111111111";
const BLOCK = "a1b2c3d4-0000-4000-8000-000000000001";

describe("deep links", () => {
  it("are built and read back, with and without a block", () => {
    const page = buildLink({ workspaceId: WORKSPACE, pageId: PAGE, blockId: null });
    expect(page).toBe(`alturing://open?workspace=${WORKSPACE}&page=${PAGE}`);
    expect(parseLink(page)).toEqual({ workspaceId: WORKSPACE, pageId: PAGE, blockId: null });
    const block = buildLink({ workspaceId: WORKSPACE, pageId: PAGE, blockId: BLOCK });
    expect(parseLink(block)).toEqual({ workspaceId: WORKSPACE, pageId: PAGE, blockId: BLOCK });
  });

  it("take spellings systems produce", () => {
    expect(parseLink(` ALTURING://open/?page=${PAGE}&workspace=${WORKSPACE} `)).toEqual({
      workspaceId: WORKSPACE,
      pageId: PAGE,
      blockId: null,
    });
  });

  it("refuse anything else", () => {
    for (const url of [
      "",
      `https://open?workspace=${WORKSPACE}&page=${PAGE}`,
      `alturing://delete?workspace=${WORKSPACE}&page=${PAGE}`,
      `alturing://open?workspace=${WORKSPACE}`,
      `alturing://open?workspace=../../etc&page=${PAGE}`,
      `alturing://open?workspace=${WORKSPACE}&page=${PAGE}&block=<script>`,
      `alturing://open?workspace=${WORKSPACE}&page=${"a".repeat(65)}`,
    ]) {
      expect(parseLink(url), url).toBeNull();
    }
  });
});
