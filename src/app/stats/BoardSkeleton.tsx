import { BENTO_HOME, BENTO_NOT_HOME } from "@/lib/statsBento";

// What the stats page shows while its figures are read, for a browser that
// already holds a door pass: the board's own shape in grey, so the page is
// visibly on its way rather than blank. It names no figure and no widget.
// The door itself never shows this -- the skeleton sits inside the page's
// Suspense boundary, below every check that can answer 404.

const HOME = BENTO_HOME.filter((w) => !BENTO_NOT_HOME.includes(w.id)).slice(0, 14);

export default function BoardSkeleton({ belowDebugBar }: { belowDebugBar: boolean }) {
  return (
    <div className="bento" data-theme="light" style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}>
      <div className="bx-outer">
        <div className="bx-shell bx-skel" aria-busy="true" data-testid="stats-skeleton">
          <div className="bx-progress on" aria-hidden="true" />
          <p className="bx-srnote" role="status">Loading the stats…</p>
          <div className="bx-header" aria-hidden="true">
            <span className="bx-skel-bar" style={{ width: 160, height: 38 }} />
            <span className="bx-skel-bar" style={{ width: 220, height: 40 }} />
            <span className="bx-skel-bar" style={{ width: 200, height: 40 }} />
          </div>
          <div className="bx-body" aria-hidden="true">
            <div className="bx-nav">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className="bx-skel-bar" style={{ height: 40, width: i === 0 ? "100%" : "80%" }} />
              ))}
            </div>
            <div className="bx-main">
              <div className="bx-top">
                <span className="bx-skel-bar" style={{ width: 280, height: 48 }} />
                <span className="bx-skel-bar" style={{ width: 420, height: 44 }} />
              </div>
              <div className="bx-grid">
                {HOME.map((w, i) => (
                  <div key={w.id} className={`bx-card bx-s${w.span} bx-skel-card${i > 5 ? " bx-wide-only" : ""}`}>
                    <span className="bx-skel-bar" style={{ width: "45%", height: 14 }} />
                    <span className="bx-skel-bar" style={{ width: "30%", height: 34 }} />
                    <span className="bx-skel-bar" style={{ width: "90%", height: 10 }} />
                    <span className="bx-skel-bar" style={{ width: "70%", height: 10 }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
