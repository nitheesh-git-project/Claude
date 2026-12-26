import { useEffect, useState } from "react";
import type { SessionLanguage } from "@/lib/sessionHindi";

type ExerciseHindi = typeof import("@/lib/exerciseHindi");

/**
 * The home exercises' Hindi, fetched the first time it is `wanted`: it is large, and most
 * screens never need it. `hindi` is null until then, and the caller shows the
 * English. `failed`: it was asked for and did not come.
 */
export function useExerciseHindi(language: SessionLanguage, wanted = true): { hindi: ExerciseHindi | null; failed: boolean } {
  const [loaded, setLoaded] = useState<ExerciseHindi | null>(null);
  const [failed, setFailed] = useState(false);
  const fetching = language === "hi" && wanted && !loaded;
  useEffect(() => {
    if (!fetching) return;
    let gone = false;
    import("@/lib/exerciseHindi").then(
      (m) => {
        if (gone) return;
        setLoaded(m);
        setFailed(false);
      },
      () => !gone && setFailed(true)
    );
    return () => {
      gone = true;
    };
  }, [fetching]);
  return { hindi: language === "hi" ? loaded : null, failed: fetching && failed };
}
