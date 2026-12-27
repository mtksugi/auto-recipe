import { describe, expect, it } from "vitest";
import { buildOpenAIRequest, responseText } from "../../worker/openai";
import recipeSchema from "../../schemas/recipe.schema.json";
import type { Env } from "../../worker/types";

const env = { OPENAI_MODEL: "test-model" } as Env;

describe("OpenAI request", () => {
  it("builds a web-search request for an URL", () => {
    const request = buildOpenAIRequest({ url: "https://example.com/recipe" }, env);
    expect(request.model).toBe("test-model");
    expect(request.tools).toEqual([{ type: "web_search" }]);
  });

  it.each([
    { url: "https://example.com/recipe" },
    { filename: "recipe.txt", mime: "text/plain", data: "c2FtcGxl" },
  ])("sends the shared schema without stored-only fields", (payload) => {
    expect(buildOpenAIRequest(payload, env).text).toEqual({
      format: { type: "json_schema", name: "auto_recipe", strict: true, schema: recipeSchema },
    });
  });

  it("rejects non-http URLs", () => {
    expect(() => buildOpenAIRequest({ url: "file:///etc/passwd" }, env)).toThrow("httpまたはhttps");
  });

  it("extracts output text from response items", () => {
    expect(responseText({ output: [{ content: [{ type: "output_text", text: "{\"ok\":true}" }] }] })).toBe('{"ok":true}');
  });
});
