import type { ComponentProps } from "react";

/**
 * The app's one on/off switch: a 48x28 track inside a 44px tap area, with a
 * knob that slides. It moves by `translate`, not by `left`: Tailwind's
 * `transition` does not animate `left`, so half the hand-drawn switches this
 * replaced jumped from one side to the other. See docs/rules/frontend.md,
 * "One way for a button to look, move and answer".
 *
 * Names itself with `aria-label`; pass `semantics="pressed"` where the
 * control is a toggle button rather than a switch.
 */
export default function SwitchButton({
  on,
  semantics = "switch",
  className = "",
  ...rest
}: Omit<ComponentProps<"button">, "children" | "role" | "aria-checked" | "aria-pressed"> & {
  on: boolean;
  semantics?: "switch" | "pressed";
}) {
  return (
    <button
      type="button"
      {...(semantics === "switch" ? { role: "switch", "aria-checked": on } : { "aria-pressed": on })}
      data-switch=""
      {...rest}
      className={`group/switch inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-60 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative block h-7 w-12 rounded-full transition-colors duration-200 ${
          on ? "bg-teal-700 group-hover/switch:bg-teal-800" : "bg-slate-400 group-hover/switch:bg-slate-500"
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform duration-200 ease-out motion-reduce:transition-none ${
            on ? "translate-x-5" : ""
          }`}
        />
      </span>
    </button>
  );
}
