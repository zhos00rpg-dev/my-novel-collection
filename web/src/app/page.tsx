import { Suspense } from "react";
import ReaderApp from "@/components/ReaderApp";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-stone-950 text-stone-400">
          載入中...
        </div>
      }
    >
      <ReaderApp />
    </Suspense>
  );
}
