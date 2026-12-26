/**
 * What a client is told a tool takes. Every assistant pays for this text in every conversation, so it
 * is shorter than what is checked: size limits and patterns are left out, and large nested shapes are
 * given by `listed` with their fields in words. `input` still checks every call in full.
 */
import { z } from "zod";
import type { AgentTool } from "./types";

const NOISE = new Set(["$schema", "additionalProperties", "maxLength", "minLength", "maxItems", "minItems", "minimum", "maximum", "pattern", "format"]);

const strip = (node: unknown, isMap = false): unknown => {
  if (Array.isArray(node)) return node.map((item) => strip(item));
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node)
      // Under `properties` the keys are field names (there is a field called "format" or "pattern").
      .filter(([key, value]) => isMap || !NOISE.has(key) || (key === "additionalProperties" && value !== false && Object.keys(value as object).length > 0))
      .map(([key, value]) => [key, strip(value, !isMap && key === "properties")])
  );
};

export const listedSchema = (tool: AgentTool<unknown>): { type: "object" } =>
  strip(z.toJSONSchema(tool.listed ?? tool.input, { io: "input", unrepresentable: "any" })) as { type: "object" };

/** A validation error an assistant can act on: for a choice of shapes, what the nearest one misses. */
export const explainInput = (error: z.ZodError): string => {
  type Issue = z.ZodError["issues"][number];
  const flat = (issues: readonly Issue[], base: PropertyKey[]): { path: PropertyKey[]; message: string }[] =>
    issues.flatMap((issue) => {
      const path = [...base, ...issue.path];
      if (issue.code === "invalid_union" && issue.errors.length) {
        const nearest = issue.errors.map((branch) => flat(branch as Issue[], path)).sort((a, b) => a.length - b.length)[0];
        return nearest;
      }
      return [{ path, message: issue.message }];
    });
  return flat(error.issues, [])
    .slice(0, 10)
    .map(({ path, message }) => `${path.join(".") || "input"}: ${message}`)
    .join("\n");
};
