import { z } from "zod";
import { ChartError, chartQuerySchema } from "@/lib/charts/query";
import { RENDER_LIMITS, renderChart, viewOf } from "@/lib/charts/render";
import { addBlock, isCustomId } from "@/lib/dashboard/layout";
import { CHART_LIMITS, changeLayout, createChart } from "@/lib/dashboard/store";
import { mutate } from "@/lib/dataset/http";
import { EditError } from "@/lib/dataset/edit";
import { recordChange } from "@/lib/history";

/** A saved chart to put on the page, or a preview to save and put there. */
const body = z.union([
  z.strictObject({ id: z.string().max(40) }),
  z.strictObject({
    title: z.string().trim().min(1).max(CHART_LIMITS.title),
    description: z.string().trim().max(CHART_LIMITS.description).optional(),
    definition: z.strictObject({ query: chartQuerySchema, code: z.string().min(1).max(RENDER_LIMITS.code) }),
  }),
]);

/** "Додати до сторінки аналітики". */
export const POST = (request: Request) =>
  mutate(request, body, async (input, userId) => {
    if ("definition" in input) {
      try {
        await renderChart(userId, input.definition, viewOf(640, "en"));
      } catch (error) {
        if (error instanceof ChartError) throw new EditError("invalid");
        throw error;
      }
    }
    const { result } = recordChange(userId, { source: "ui", action: "save_chart" }, () => {
      const id = "id" in input ? input.id : createChart(userId, { ...input, createdBy: "user" }).id;
      if (!isCustomId(id)) throw new EditError("not_found");
      changeLayout(userId, (layout) => addBlock(layout, id));
      return id;
    });
    return { id: result };
  });
