import { useEffect, useRef, useState } from "react";
import "./MarqueeText.css";

const GAP = 32; // px kati ya marudio ya maandishi

/**
 * Maandishi yanatembea TU yakizidi upana wa nafasi yake.
 * Yakitosha, yanabaki katikati kama kawaida (hakuna mwendo).
 */
export default function MarqueeText({ children, speed = 45, className = "", onDone }) {
  const boxRef = useRef(null);
  const textRef = useRef(null);
  const [state, setState] = useState({ overflow: false, shift: 0, duration: 0 });

  useEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return undefined;

    const measure = () => {
      const w = text.getBoundingClientRect().width;
      const overflow = w > box.clientWidth + 1;
      setState((prev) => {
        const next = {
          overflow,
          shift: Math.round(w + GAP),
          duration: Math.max(6, (w + GAP) / speed),
        };
        return prev.overflow === next.overflow && prev.shift === next.shift && prev.duration === next.duration
          ? prev
          : next;
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(text);
    return () => ro.disconnect();
  }, [children, speed]);

  // Maandishi yanayotosha: baada ya sekunde 5 mwambie mzazi aendelee
  useEffect(() => {
    if (state.overflow || !onDone) return undefined;
    const id = setTimeout(onDone, 5000);
    return () => clearTimeout(id);
  }, [state.overflow, onDone]);

  return (
    <div
      ref={boxRef}
      className={`mq ${state.overflow ? "mq--run" : ""} ${className}`}
      style={{
        "--mq-shift": `${state.shift}px`,
        "--mq-duration": `${state.duration}s`,
      }}
    >
      <div className="mq__track" onAnimationIteration={onDone}>
        <span ref={textRef} className="mq__item">
          {children}
        </span>
        {state.overflow && (
          <span className="mq__item" aria-hidden="true">
            {children}
          </span>
        )}
      </div>
    </div>
  );
}
