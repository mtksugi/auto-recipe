import { describe, expect, it } from "vitest";
import recipeSchema from "../../schemas/recipe.schema.json";
import { outputRecipeSchema, withOptionalFields } from "../../worker/recipe-schema";
import type { JsonSchema } from "../../worker/recipe-schema";
import { validateSchema } from "../../worker/storage";
import bundledRecipes from "../../web/data/recipes.json";

const [recipe] = bundledRecipes;
const withMemo = {
  ...recipe,
  memo: "全体",
  steps: recipe.steps.map((step) => ({ ...step, memo: "手順" })),
};
const memo: JsonSchema = { type: "string" };
const extended = withOptionalFields(recipeSchema, {
  properties: { memo, steps: { items: { properties: { memo } } } },
});

function objectSchemas(schema: JsonSchema): JsonSchema[] {
  const children = [...Object.values(schema.properties ?? {}), ...(schema.items ? [schema.items] : [])];
  return [...(schema.properties ? [schema] : []), ...children.flatMap(objectSchemas)];
}

describe("recipe schemas", () => {
  it("accepts recipes with and without an added optional field", () => {
    expect(() => validateSchema(recipe, extended)).not.toThrow();
    expect(() => validateSchema(withMemo, extended)).not.toThrow();
  });

  it("still validates added fields and rejects undeclared ones", () => {
    expect(() => validateSchema({ ...recipe, memo: 1 }, extended)).toThrow("recipe.memo");
    expect(() => validateSchema({ ...recipe, other: "" }, extended)).toThrow("recipe.other");
  });

  it("does not change the shared definition when fields are added", () => {
    expect(() => validateSchema(withMemo, recipeSchema)).toThrow("保存できません");
  });

  it("refuses to change existing definitions", () => {
    expect(() => withOptionalFields(recipeSchema, { required: ["memo"] })).toThrow("変更できません");
    expect(() => withOptionalFields(recipeSchema, { properties: { title: { type: "integer" } } })).toThrow("recipe.title");
    expect(() => withOptionalFields(recipeSchema, { properties: { title: { properties: { memo } } } })).toThrow("オブジェクト");
    expect(() => withOptionalFields(recipeSchema, { items: {} })).toThrow("配列");
  });

  it("keeps every OpenAI output field required, as strict mode demands", () => {
    for (const schema of objectSchemas(outputRecipeSchema)) {
      expect(schema.additionalProperties).toBe(false);
      expect([...schema.required ?? []].sort()).toEqual(Object.keys(schema.properties ?? {}).sort());
    }
  });
});
