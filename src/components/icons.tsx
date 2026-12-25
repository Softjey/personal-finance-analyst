/** Line icons in the same hand as the navigation's. Always decorative: the button carries the name. */
function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const EditIcon = () => <Icon d="M11.6 3.4a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L7 14l-3.8.8L4 11zM10.2 4.8l3 3" />;

export const CloseIcon = ({ size }: { size?: number }) => <Icon size={size} d="M4.8 4.8l8.4 8.4M13.2 4.8l-8.4 8.4" />;

/** Points right; a button with aria-expanded="true" turns it down (see globals.css). */
export const ChevronIcon = () => <Icon size={16} d="M7 4.5l4.5 4.5L7 13.500" />;
