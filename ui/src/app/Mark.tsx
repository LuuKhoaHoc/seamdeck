// The seamdeck glyph: `s` and `d` on a 16 px grid (docs/brand/glyph.svg). Draw it at 16 or 32 px;
// other sizes land off the pixel grid and blur.
export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      <path className="sd-mark-s" d="M1 7A2 2 0 0 1 3 5H7V7H3V9H5A2 2 0 0 1 7 11V13A2 2 0 0 1 5 15H1V13H5V11H3A2 2 0 0 1 1 9Z" />
      <path className="sd-mark-d" fillRule="evenodd" d="M13 1H15V15H11A3 3 0 0 1 8 12V8A3 3 0 0 1 11 5H13ZM13 7V13H11A1 1 0 0 1 10 12V8A1 1 0 0 1 11 7Z" />
    </svg>
  );
}
