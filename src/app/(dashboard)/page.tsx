import { DataFrame } from "@/components/legacy/data-frame";
import { Overview } from "@/components/overview";

export default function OverviewPage() {
  return (
    <DataFrame page="overview">
      <Overview />
    </DataFrame>
  );
}
