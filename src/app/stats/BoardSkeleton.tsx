import { BENTO_SECTIONS } from "@/lib/statsBento";

// What the stats page shows while its figures are read, for a browser that
// already holds a door pass: Today's own shape in grey, so the page is
// visibly on its way rather than blank. It names no figure and no widget.
// The door itself never shows this -- the skeleton sits inside the page's
// Suspense boundary, below every check that can answer 404.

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
              {BENTO_SECTIONS.map((s, i) => (
                <span key={s.id} className="bx-skel-bar" style={{ height: 40, width: i === 0 ? "100%" : "80%" }} />
              ))}
            </div>
            <div className="bx-main">
              <div className="bx-top">
                <span className="bx-skel-bar" style={{ width: 280, height: 48 }} />
                <span className="bx-skel-bar" style={{ width: 420, height: 44 }} />
              </div>
              <div className="st-tiles">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="st-tile">
                    <span className="bx-skel-bar" style={{ width: "45%", height: 14 }} />
                    <span className="bx-skel-bar" style={{ width: "60%", height: 32 }} />
                    <span className="bx-skel-bar" style={{ width: "80%", height: 12 }} />
                  </div>
                ))}
              </div>
              <div className="st-card wide">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span key={i} className="bx-skel-bar" style={{ width: i ? "100%" : "30%", height: i ? 34 : 18, marginBottom: 16, display: "block" }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
