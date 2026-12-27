import { CategoriesView } from "@/components/categories-view";
import { DataFrame } from "@/components/legacy/data-frame";

export default function CategoriesPage() {
  return (
    <DataFrame page="categories">
      <CategoriesView />
    </DataFrame>
  );
}
