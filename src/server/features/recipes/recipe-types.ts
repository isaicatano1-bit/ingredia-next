import "server-only";
import type { z } from "zod";
import type { recipeInputSchema } from "./schemas/recipe";

export type RecipeInput = z.output<typeof recipeInputSchema>;
export type { Recipe as RecipeDto, RecipeAdditionalCosts } from "@/features/recipes/types/recipe";
