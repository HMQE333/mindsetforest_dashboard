import { describe, it, expect } from "vitest";
import { positionBlocks, clock } from "../lib/time-blocks";
import { parseActions } from "../lib/assistant-actions";

describe("time blocking", () => {
  it("uses separate lanes for overlaps but reuses space for adjacent blocks", () => {
    const rows = [[540,615],[600,645],[645,705],[600,610],[null,null]].map(([start_minute,end_minute]) => ({start_minute,end_minute}));
    const sorted = positionBlocks(rows);
    expect(sorted.map(b => b.count)).toEqual([3,3,3,1]);
    expect(sorted.map(b => b.lane)).toEqual([0,1,2,0]);
    expect(clock(1440)).toBe("24:00");
    expect(clock(0)).toBe("00:00");
  });
});

describe("Cooking assistant", () => {
  const recipe = {type:"add_recipe", title:"Soup", ingredients:"Water, carrots", instructions:"Simmer", servings:3};
  const parse = (o: unknown) => parseActions("```action\n" + JSON.stringify(o) + "\n```", []).actions;
  it("allows explicit complete recipes", () => {
    expect(parse(recipe)).toMatchObject([recipe]);
  });
  it("rejects incomplete or invalid drafts", () => {
    expect(parse({...recipe, servings:-1})).toEqual([]);
    expect(parse({...recipe, instructions:""})).toEqual([]);
  });
});
