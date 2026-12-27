import recipeSchema from "../schemas/recipe.schema.json";

export interface JsonSchema {
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  additionalProperties?: boolean;
}

// 保存データだけに認める任意の項目。recipe.schema.jsonと同じ階層をたどり、新しい項目だけを書く。
// 例: { properties: { steps: { items: { properties: { memo: { type: "string" } } } } } }
const storedOnlyFields: JsonSchema = {
  properties: {
    steps: {
      items: {
        properties: {
          amounts: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["start", "text", "ingredient_refs", "use", "share"],
              properties: {
                start: { type: "integer", minimum: 0 },
                text: { type: "string" },
                ingredient_refs: { type: "array", items: { type: "string" } },
                use: { type: "string", enum: ["all", "part", "rest", "written"] },
                share: { type: ["string", "null"] },
              },
            },
          },
          amounts_off: { type: "boolean" },
        },
      },
    },
  },
};

export function withOptionalFields(base: JsonSchema, added: JsonSchema, path = "recipe"): JsonSchema {
  const unsupported = Object.keys(added).find((key) => key !== "properties" && key !== "items");
  if (unsupported) throw new Error(`${path}の既存の定義(${unsupported})は変更できません`);

  const extended = { ...base };
  if (added.items) {
    if (!base.items) throw new Error(`${path}は配列ではありません`);
    extended.items = withOptionalFields(base.items, added.items, `${path}[]`);
  }
  if (added.properties) {
    if (!base.properties) throw new Error(`${path}はオブジェクトではありません`);
    extended.properties = { ...base.properties };
    for (const [key, field] of Object.entries(added.properties)) {
      const existing = base.properties[key];
      extended.properties[key] = existing ? withOptionalFields(existing, field, `${path}.${key}`) : field;
    }
  }
  return extended;
}

// OpenAIへの出力指定。strictモードのため、任意の項目を加えない。
export const outputRecipeSchema: JsonSchema = recipeSchema;

export const storedRecipeSchema = withOptionalFields(recipeSchema, storedOnlyFields);
