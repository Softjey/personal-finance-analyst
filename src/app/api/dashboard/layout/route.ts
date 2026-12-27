import { z } from "zod";
import { layoutSchema } from "@/lib/dashboard/layout";
import { resetLayout, saveLayout } from "@/lib/dashboard/store";
import { mutate } from "@/lib/dataset/http";

const Body = z.strictObject({ layout: layoutSchema });

export async function PUT(request: Request) {
  return mutate(request, Body, async ({ layout }, userId) => saveLayout(userId, layout));
}

/** "Повернути стандартний". */
export async function DELETE(request: Request) {
  return mutate(request, null, async (_, userId) => resetLayout(userId));
}
