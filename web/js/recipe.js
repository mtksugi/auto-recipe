import { createIngredientIndex } from "./ingredients.js";
import { normalize } from "./normalize.js";
import { recipeSource } from "./sources.js";

const EMPTY_INDEX = createIngredientIndex();

function ingredientTerms(items, index) {
  return (items ?? []).flatMap((item) => [
    ...[item.name, item.reading, ...(item.aliases ?? [])].map(normalize),
    ...index.searchTerms(item.name),
  ]);
}

function sourceTerms(recipe, names) {
  const source = recipeSource(recipe);
  if (!source.url) return [normalize(source.name)];
  // 絞り込みに出す名前でも、そのサイトのすべてのレシピが見つかるようにする。
  return [source.name, names.get(source.key), source.host, new URL(source.url).hostname].map(normalize);
}

export function scoreRecipe(recipe, query, index = EMPTY_INDEX, names = new Map()) {
  if (!query) return 0;
  const queries = index.queryTerms(query);
  const matches = (terms) => terms.some((term) => queries.some((q) => term.includes(q)));
  if (matches([recipe.title, recipe.title_reading].map(normalize))) return 100;
  if (matches(ingredientTerms(recipe.main_ingredients, index))) return 80;
  if (matches((recipe.categories ?? []).map(normalize))) return 60;
  if (matches(ingredientTerms(recipe.ingredients, index))) return 40;
  if (matches((recipe.tags ?? []).map(normalize))) return 20;
  if (matches(sourceTerms(recipe, names))) return 10;
  return -1;
}

export function filterRecipes(recipes, filters = {}, index = EMPTY_INDEX, names = new Map()) {
  const query = normalize(filters.query);
  const mainIngredients = filters.mainIngredients ?? [];
  return recipes
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, query, index, names) }))
    .filter(({ recipe, score }) => {
      if (query && score < 0) return false;
      if (filters.category && !(recipe.categories ?? []).includes(filters.category)) return false;
      if (filters.source && recipeSource(recipe).key !== filters.source) return false;
      if (!mainIngredients.length) return true;
      const names = index.filterItems(recipe).map((item) => item.filterName);
      return mainIngredients.every((name) => names.includes(name));
    })
    .sort((a, b) => b.score - a.score || a.recipe.title.localeCompare(b.recipe.title, "ja"))
    .map(({ recipe }) => recipe);
}

export function uniqueValues(values) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, "ja"));
}

export function resolveSelection(recipes, selectedId) {
  const selected = recipes.find((recipe) => recipe.id === selectedId);
  if (selected) return { recipe: selected, changed: false };
  return { recipe: recipes[0] ?? null, changed: true };
}

export function parseNumber(value) {
  const text = String(value ?? "").replace(/と/g, " ").replace(/／/g, "/").trim();
  const mixed = text.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return null;
}

function formatNumber(value) {
  if (Math.abs(value - Math.round(value)) < 0.0001) return String(Math.round(value));
  return `約${value.toFixed(1).replace(/\.0$/, "")}`;
}

export function scaledAmount(amount, factor) {
  if (amount == null || factor === 1) return amount;
  const range = String(amount).match(/^(.*?)\s*[〜～-]\s*(.*?)$/);
  if (range) {
    const low = parseNumber(range[1]);
    const high = parseNumber(range[2]);
    if (low != null && high != null) return `${formatNumber(low * factor)}〜${formatNumber(high * factor)}`;
  }
  const value = parseNumber(amount);
  return value == null ? amount : formatNumber(value * factor);
}

export function displayAmount(ingredient, recipe, targetServings) {
  const amount = ingredient.amount;
  const unit = ingredient.unit ?? "";
  if (amount == null && !unit) return "適量";
  const factor = recipe.servings && targetServings ? targetServings / recipe.servings : 1;
  const shown = ingredient.scalable ? scaledAmount(amount, factor) : amount;
  if (!unit) return shown ?? "適量";
  if (/^(大さじ|小さじ|カップ)$/.test(unit)) return `${unit}${shown ?? ""}`;
  if (/^(本|個|枚|袋|缶|束|片|パック|g|kg|ml|cc)$/.test(unit)) return `${shown ?? ""}${unit}`;
  return `${shown ?? ""} ${unit}`.trim();
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}
