import { Suspense } from "react";
import { ExerciseChartScreen } from "@/components/progress/exercise-chart-screen";

// กราฟรายท่า (R5 · UX 23.3.2) — path คงที่ + ?id= เพื่อเปิดออฟไลน์ได้ · useSearchParams ต้องอยู่ใน Suspense
export default function ProgressExercisePage() {
  return (
    <Suspense fallback={null}>
      <ExerciseChartScreen />
    </Suspense>
  );
}
