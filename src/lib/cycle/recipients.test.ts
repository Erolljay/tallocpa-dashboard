import { describe, expect, it } from "vitest";
import { lastReminderTo, makersOf } from "./recipients";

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

describe("who gets the email the day before the cutoff", () => {
  it("the makers, except anyone who just got the approver's reminder for the same documents", () => {
    expect(lastReminderTo([ana, ben, cora, vic], false)).toEqual(["ben", "cora"]);
    expect(lastReminderTo([ana, ben, cora, vic], true)).toEqual(["ben"]);
    // One person who does everything, or no maker at all: they already have it.
    expect(lastReminderTo([cora], true)).toEqual([]);
    expect(lastReminderTo([ana], true)).toEqual([]);
    // A client with only a maker: the approver's reminder reached nobody.
    expect(lastReminderTo([ben], true)).toEqual(["ben"]);
  });
});
