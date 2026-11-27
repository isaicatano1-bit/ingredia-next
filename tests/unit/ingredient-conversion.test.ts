import { describe, expect, it } from "vitest";
import { convertForIngredient } from "@/server/features/units/ingredient-conversion";
import type { UnitReference } from "@/server/features/units/unit-conversion";

function unit(abbreviation: string, measurementType: UnitReference["measurementType"]): UnitReference {
  return { id: abbreviation, name: abbreviation, abbreviation, measurementType };
}

const kg = unit("kg", "MASS");
const g = unit("g", "MASS");
const liter = unit("l", "VOLUME");
const box = unit("box", "OTHER");
const rules = [{ unitId: box.id, factor: "5" }, { unitId: liter.id, factor: "0.75" }];

describe("ingredient-specific conversions", () => {
  it("converts in either direction through the consumption unit at decimal precision", () => {
    expect(convertForIngredient("1.25", box, g, kg, rules).toString()).toBe("6250");
    expect(convertForIngredient("1500", g, liter, kg, rules).toString()).toBe("2");
    expect(convertForIngredient("3", liter, box, kg, rules).toString()).toBe("0.45");
  });

  it("requires an explicit ingredient rule for a packaging unit or dimension change", () => {
    expect(() => convertForIngredient("1", box, g, kg, [])).toThrow();
    expect(() => convertForIngredient("1", liter, g, kg, rules.slice(0, 1))).toThrow();
    expect(convertForIngredient("1000", g, kg, kg, []).toString()).toBe("1");
  });
});
