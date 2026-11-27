import { describe, expect, it } from "vitest";
import {
  calculateActualGrossMargin,
  calculateIngredientLineCost,
  calculateSuggestedSellingPrice,
  formatCost,
  formatMoney,
  formatSuggestedPrice,
} from "@/server/features/recipes/costing/recipe-costing-calculator";
import { AppError } from "@/server/api/errors/app-error";

describe("Recipe costing calculator", () => {
  describe("Line cost calculation", () => {
    it("multiplies quantity and unit price with exact decimal precision", () => {
      // 0.25 kg * 5000 = 1250
      const cost = calculateIngredientLineCost("0.25", "5000");
      expect(formatCost(cost)).toBe("1250.0000");
    });

    it("avoids floating point errors present in native JavaScript", () => {
      // Native JS: 0.1 * 0.2 = 0.020000000000000004
      const cost = calculateIngredientLineCost("0.1", "0.2");
      expect(formatCost(cost)).toBe("0.0200");
    });

    it("rejects non-finite quantities and historical prices", () => {
      expect(() => calculateIngredientLineCost("1", "NaN")).toThrowError(AppError);
      expect(() => calculateIngredientLineCost("Infinity", "1")).toThrowError(AppError);
    });

    it("rejects negative quantities or prices", () => {
      expect(() => calculateIngredientLineCost("-1", "10")).toThrowError(AppError);
      expect(() => calculateIngredientLineCost("1", "-10")).toThrowError(AppError);
    });
  });

  describe("Suggested selling price (gross margin)", () => {
    it("calculates suggested selling price from total cost and target gross margin", () => {
      // Cost: 6500, Target margin: 35% (0.35)
      // Selling price = 6500 / (1 - 0.35) = 6500 / 0.65 = 10000
      const price = calculateSuggestedSellingPrice("6500", "0.35");
      expect(formatMoney(price)).toBe("10000.00");
    });

    it("rounds the recommended portion price up to preserve the target margin", () => {
      const price = formatSuggestedPrice(calculateSuggestedSellingPrice("4.21", "0.18"));
      expect(price).toBe("5.14");
      expect(calculateActualGrossMargin(price, "4.21").gte("0.18")).toBe(true);
    });

    it("handles zero margin (break-even)", () => {
      const price = calculateSuggestedSellingPrice("6500", "0");
      expect(formatMoney(price)).toBe("6500.00");
    });

    it("rejects target margin equal to or greater than 1 (100%)", () => {
      expect(() => calculateSuggestedSellingPrice("1000", "1")).toThrowError(AppError);
      expect(() => calculateSuggestedSellingPrice("1000", "1.2")).toThrowError(AppError);
    });

    it("rejects negative target margin", () => {
      expect(() => calculateSuggestedSellingPrice("1000", "-0.1")).toThrowError(AppError);
    });
  });

  describe("Actual gross margin calculation", () => {
    it("calculates gross margin from selling price and total cost", () => {
      // Selling Price: 10000, Total Cost: 6500
      // Actual Margin = (10000 - 6500) / 10000 = 3500 / 10000 = 0.35 (35%)
      const margin = calculateActualGrossMargin("10000", "6500");
      expect(margin.toFixed(4)).toBe("0.3500");
    });

    it("calculates margin correctly with fractional numbers", () => {
      // Selling Price: 15384.62, Total Cost: 10000
      // Margin = (15384.62 - 10000) / 15384.62 = 5384.62 / 15384.62 = 0.35000019...
      const margin = calculateActualGrossMargin("15384.62", "10000");
      expect(margin.toFixed(2)).toBe("0.35");
    });

    it("rejects zero or negative selling prices", () => {
      expect(() => calculateActualGrossMargin("0", "1000")).toThrowError(AppError);
      expect(() => calculateActualGrossMargin("-500", "1000")).toThrowError(AppError);
    });

    it("calculates zero or negative margin when selling price is less than cost", () => {
      const margin = calculateActualGrossMargin("5000", "6000");
      expect(margin.isNegative()).toBe(true);
      expect(margin.toFixed(4)).toBe("-0.2000");
    });
  });
});
