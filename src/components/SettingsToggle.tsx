export function SettingsToggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 rounded-full border-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? "bg-[#ececec]" : "bg-[#2f2f2f]"
      }`}
      style={{
        boxSizing: "border-box",
        display: "block",
        width: 46,
        minWidth: 46,
        maxWidth: 46,
        height: 28,
        minHeight: 28,
        maxHeight: 28,
        flex: "0 0 46px",
        padding: 0,
        appearance: "none",
        WebkitAppearance: "none",
        lineHeight: 0,
      }}
    >
      <span
        className={`absolute top-1/2 h-[18px] w-[18px] -translate-y-1/2 rounded-full transition-[left,background-color] duration-200 ${
          checked ? "bg-[#161616]" : "bg-[#ececec]"
        }`}
        style={{ left: checked ? 24 : 4 }}
      />
    </button>
  );
}
