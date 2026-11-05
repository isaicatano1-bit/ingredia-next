import { describe, expect, it } from "vitest";
import { convertQuantity, type UnitReference } from "@/server/features/units/unit-conversion";
import { AppError } from "@/server/api/errors/app-error";

describe("Unit conversion system", () => {
  const kg: UnitReference = { id: "u-kg", name: "Kilogram", abbreviation: "kg", measurementType: "MASS" };
  const g: UnitReference = { id: "u-g", name: "Gram", abbreviation: "g", measurementType: "MASS" };
  const mg: UnitReference = { id: "u-mg", name: "Milligram", abbreviation: "mg", measurementType: "MASS" };
  const lb: UnitReference = { id: "u-lb", name: "Pound", abbreviation: "lb", measurementType: "MASS" };

  const l: UnitReference = { id: "u-l", name: "Liter", abbreviation: "l", measurementType: "VOLUME" };
  const ml: UnitReference = { id: "u-ml", name: "Milliliter", abbreviation: "ml", measurementType: "VOLUME" };
  const cl: UnitReference = { id: "u-cl", name: "Centiliter", abbreviation: "cl", measurementType: "VOLUME" };

  const unit: UnitReference = { id: "u-ea", name: "Unit", abbreviation: "ud", measurementType: "COUNT" };
  const dozen: UnitReference = { id: "u-doz", name: "Dozen", abbreviation: "docena", measurementType: "COUNT" };

  const customOther: UnitReference = { id: "u-other", name: "Handful", abbreviation: "manojo", measurementType: "OTHER" };
  const unknownMass: UnitReference = { id: "u-weird", name: "WeirdMass", abbreviation: "wmass", measurementType: "MASS" };

  it("converts identical units 1:1 regardless of factors", () => {
    const result = convertQuantity("250", customOther, customOther);
    expect(result.toString()).toBe("250");
  });

  describe("Mass conversions", () => {
    it("converts grams to kilograms correctly", () => {
      const result = convertQuantity("250", g, kg);
      expect(result.toString()).toBe("0.25");
    });

    it("converts kilograms to grams correctly", () => {
      const result = convertQuantity("1.5", kg, g);
      expect(result.toString()).toBe("1500");
    });

    it("converts milligrams to grams correctly", () => {
      const result = convertQuantity("500", mg, g);
      expect(result.toString()).toBe("0.5");
    });

    it("converts pounds to kilograms accurately", () => {
      const result = convertQuantity("2", lb, kg);
      expect(result.toString()).toBe("0.90718474");
    });
  });

  describe("Volume conversions", () => {
    it("converts milliliters to liters correctly", () => {
      const result = convertQuantity("750", ml, l);
      expect(result.toString()).toBe("0.75");
    });

    it("converts liters to milliliters correctly", () => {
      const result = convertQuantity("2.25", l, ml);
      expect(result.toString()).toBe("2250");
    });

    it("converts centiliters to milliliters correctly", () => {
      const result = convertQuantity("10", cl, ml);
      expect(result.toString()).toBe("100");
    });
  });

  describe("Count conversions", () => {
    it("converts dozens to single units correctly", () => {
      const result = convertQuantity("2", dozen, unit);
      expect(result.toString()).toBe("24");
    });

    it("converts single units to dozens correctly", () => {
      const result = convertQuantity("6", unit, dozen);
      expect(result.toString()).toBe("0.5");
    });
  });

  describe("Invalid and unavailable conversions", () => {
    it("rejects cross-dimension conversion between MASS and VOLUME", () => {
      expect(() => convertQuantity("100", g, ml)).toThrowError(AppError);
      try {
        convertQuantity("100", g, ml);
      } catch (err) {
        expect((err as AppError).code).toBe("INCOMPATIBLE_UNITS");
      }
    });

    it("rejects cross-dimension conversion between MASS and COUNT", () => {
      expect(() => convertQuantity("1", kg, unit)).toThrowError(AppError);
    });

    it("rejects conversion involving 'OTHER' measurement type", () => {
      expect(() => convertQuantity("10", customOther, kg)).toThrowError(AppError);
      try {
        convertQuantity("10", customOther, kg);
      } catch (err) {
        expect((err as AppError).code).toBe("INCOMPATIBLE_UNITS");
      }
    });

    it("rejects unit with unknown abbreviation within valid dimension", () => {
      expect(() => convertQuantity("10", unknownMass, kg)).toThrowError(AppError);
      try {
        convertQuantity("10", unknownMass, kg);
      } catch (err) {
        expect((err as AppError).code).toBe("UNAVAILABLE_CONVERSION");
      }
    });

    it("rejects negative quantities", () => {
      expect(() => convertQuantity("-5", g, kg)).toThrowError(AppError);
    });
  });
});
