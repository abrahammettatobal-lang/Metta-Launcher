import { cx } from "./cx";

interface ToggleProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-all duration-200 ease-soft disabled:opacity-50",
        checked
          ? "border-gold-500 bg-gold-500"
          : "border-[#45464a] bg-[#2c2d31]",
      )}
    >
      <span
        className={cx(
          "absolute top-[2px] h-[16px] w-[16px] rounded-full bg-canvas-deep transition-all duration-300 ease-soft",
          checked
            ? "left-[21px] bg-ink"
            : "left-[2px] bg-[#aaa9a5]",
        )}
      />
    </button>
  );
}
