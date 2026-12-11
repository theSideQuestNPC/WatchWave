/** Small static gifts at the edge; the canvas owns all accumulating snow. */
export function ChristmasScene() {
  return (
    <svg className="christmas-winter-gifts" viewBox="0 0 140 85" fill="none" aria-hidden="true">
      <path className="christmas-gift-pine" d="M14 42h46v36H14zM10 34h54v10H10z" />
      <path className="christmas-gift-gold" d="M32 34h9v44h-9zM23 34c-18-20 9-22 14 0 7-23 31-19 14 0" />
      <path className="christmas-gift-ice" d="M73 30h48v48H73zM69 22h56v11H69z" />
      <path className="christmas-gift-gold" d="M93 22h8v56h-8zM81 22C60 2 91 0 97 22c5-25 33-22 16 0" />
      <path className="christmas-gift-gold" d="m48 8 2 5 6 1-5 4 1 6-4-3-5 3 1-6-4-4 6-1z" />
    </svg>
  );
}
