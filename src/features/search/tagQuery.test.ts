import { describe, expect, it } from "vitest";
import type { TagDef } from "../workspace/tags";
import type { TagPiece } from "./searchInput";
import { taggedPages } from "./tagQuery";

const def = (id: string, name: string): TagDef => ({ id, name, color: "gray", createdAt: 1 });
const defs = [def("t1", "Projekt"), def("t2", "Programm"), def("t3", "Urlaub")];
const tagsOfPages = new Map([
  ["a", ["t1", "t3"]],
  ["b", ["t1"]],
  ["c", ["t2"]],
  ["d", ["t3"]],
]);
const piece = (name: string, excluded = false, growing = false): TagPiece => ({
  name,
  excluded,
  growing,
});
const sorted = (result: { only: string[] | null; except: string[] }) => ({
  only: result.only && [...result.only].sort(),
  except: [...result.except].sort(),
});

describe("pages of the tags of a search (D-144)", () => {
  it("lets through nothing in particular without tags", () => {
    expect(taggedPages([], null, defs, tagsOfPages)).toEqual({ only: null, except: [] });
  });

  it("wants every tag asked for, names in any letter case, and the tag of the filters too", () => {
    expect(sorted(taggedPages([piece("projekt")], null, defs, tagsOfPages))).toEqual({
      only: ["a", "b"],
      except: [],
    });
    expect(taggedPages([piece("Projekt"), piece("URLAUB")], null, defs, tagsOfPages).only).toEqual([
      "a",
    ]);
    expect(taggedPages([piece("Projekt")], "t3", defs, tagsOfPages).only).toEqual(["a"]);
    expect(taggedPages([], "t2", defs, tagsOfPages).only).toEqual(["c"]);
  });

  it("finds nothing for a name no tag has, and leaves out the pages of a tag to leave out", () => {
    expect(taggedPages([piece("Pro")], null, defs, tagsOfPages).only).toEqual([]);
    expect(sorted(taggedPages([piece("urlaub", true)], null, defs, tagsOfPages))).toEqual({
      only: null,
      except: ["a", "d"],
    });
    expect(taggedPages([piece("gibt es nicht", true)], null, defs, tagsOfPages).except).toEqual([]);
  });

  it("lets a name being typed stand for every tag that starts so", () => {
    expect(sorted(taggedPages([piece("pro", false, true)], null, defs, tagsOfPages))).toEqual({
      only: ["a", "b", "c"],
      except: [],
    });
  });
});
