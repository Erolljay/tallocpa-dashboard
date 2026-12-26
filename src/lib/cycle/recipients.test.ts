import { describe, expect, it } from "vitest";
import { makersOf } from "./recipients";

const ana = { user_id: "ana", access: "full", also_maker: false };
const ben = { user_id: "ben", access: "uploader", also_maker: true };
const cora = { user_id: "cora", access: "full", also_maker: true };
const vic = { user_id: "vic", access: "viewer", also_maker: true };

describe("who gets the monthly document request", () => {
  it("the makers, and whoever is both", () => {
    expect(makersOf([ana, ben, cora, vic])).toEqual(["ben", "cora"]);
  });

  it("the approvers when the client has no maker, never a viewer", () => {
    expect(makersOf([ana, vic])).toEqual(["ana"]);
    expect(makersOf([vic])).toEqual([]);
    expect(makersOf([])).toEqual([]);
  });
});
