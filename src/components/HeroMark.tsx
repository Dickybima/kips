import { useEffect, useRef } from "react";

/**
 * The KIPS logo at the centre of the Home rings: it fades in, floats, glows
 * between Farcaster purple and Base blue, gets a light sweep along its lines,
 * and tilts a little toward the pointer. Still for people who ask for less motion.
 */
export function HeroMark() {
  const tilt = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = tilt.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth;
        const dy = (e.clientY - (r.top + r.height / 2)) / window.innerHeight;
        el.style.setProperty("--ry", `${(dx * 28).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${(-dy * 28).toFixed(2)}deg`);
      });
    };
    const reset = () => {
      el.style.setProperty("--ry", "0deg");
      el.style.setProperty("--rx", "0deg");
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", reset);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", reset);
    };
  }, []);

  return (
    <div className="hero-mark rise" aria-hidden="true">
      <div className="hero-mark-float">
        <div className="hero-mark-tilt" ref={tilt}>
          <span className="hero-mark-glow" />
          <img src="/logo-mark.png" alt="" width={720} height={720} decoding="async" />
          <span className="hero-mark-sweep" />
        </div>
      </div>
    </div>
  );
}
