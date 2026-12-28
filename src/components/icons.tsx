/**
 * The icons of the approved mockups, path for path. Always decorative: the button carries the name.
 * Each takes what an <svg> takes, so a class sizes it (`className="size-4"`).
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import { cn } from "@/lib/utils";

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };
export type IconType = ComponentType<IconProps>;

const icon = (grid: 18 | 24, stroke: number, size: number, shapes: ReactNode): IconType =>
  function Icon({ size: given = size, ...props }: IconProps) {
    return (
      <svg width={given} height={given} viewBox={`0 0 ${grid} ${grid}`} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {shapes}
      </svg>
    );
  };

const nav = (shapes: ReactNode) => icon(18, 1.7, 18, shapes);
const line = (d: string, size = 18, stroke = 1.8) => icon(24, stroke, size, <path d={d} />);

/* The sections and the account menu. */
export const LogoIcon = nav(<path d="M3 14V9M9 14V4M15 14v-6" />);
export const UploadIcon = nav(<path d="M9 12V3M5.5 6.5 9 3l3.5 3.5M3 12v3h12v-3" />);
export const AnalyticsIcon = nav(
  <>
    <rect x="2" y="2" width="6" height="6" rx="1.5" />
    <rect x="10" y="2" width="6" height="4" rx="1.5" />
    <rect x="2" y="10" width="6" height="6" rx="1.5" />
    <rect x="10" y="8" width="6" height="8" rx="1.5" />
  </>
);
export const OperationsIcon = nav(<path d="M3 5h12M3 9h12M3 13h8" />);
export const AccountsIcon = nav(
  <>
    <rect x="2" y="4" width="14" height="10" rx="2" />
    <path d="M2 8h14M5 11.5h3" />
  </>
);
export const AssistantIcon = nav(<path d="M8 2l1.5 4L13 7.5 9.5 9 8 13 6.5 9 3 7.5 6.5 6zM13.5 11l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />);
export const SettingsIcon = nav(
  <>
    <path d="M3 5h7M14 5h1M3 13h1M8 13h7" />
    <circle cx="12" cy="5" r="2" />
    <circle cx="6" cy="13" r="2" />
  </>
);
export const TagIcon = nav(
  <>
    <path d="M3 3h6l6 6-6 6-6-6z" />
    <circle cx="6.5" cy="6.5" r="1" />
  </>
);
export const UpDownIcon = nav(<path d="M6 7l3-3 3 3M6 11l3 3 3-3" />);
/** The "+" of the phone's bar. */
export const AddIcon = nav(<path d="M9 3v12M3 9h12" />);

/* Controls. */
export const ChevronDownIcon = line("M6 9l6 6 6-6", 14);
export const ChevronRightIcon = line("M9 6l6 6-6 6", 16);
export const BackIcon = line("M15 6l-6 6 6 6");
export const CloseIcon = line("M6 6l12 12M18 6L6 18");
export const PlusIcon = line("M12 5v14M5 12h14");
export const CheckIcon = line("M5 12l5 5 9-10", 16, 2.4);
export const MinusIcon = line("M5 12h14", 16, 2.4);
export const FilterIcon = line("M4 6h16M7 12h10M10 18h4");
export const AdjustIcon = line("M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6", 16);
export const SearchIcon = icon(
  24,
  1.8,
  18,
  <>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5" />
  </>
);
export const MoreIcon = icon(
  24,
  1.8,
  18,
  <>
    <circle cx="5" cy="12" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="19" cy="12" r="1.2" />
  </>
);
export const PencilIcon = line("M4 20h4L19 9l-4-4L4 16zM13 7l4 4", 16);
export const ManualIcon = line("M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4", 20);
export const ExternalIcon = line("M7 17L17 7M9 7h8v8", 16);
export const SparkleIcon = line("M12 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2z");
export const ChatIcon = line("M4 5h16v11H11l-5 4v-4H4z");
export const AttachIcon = line("M20 11l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 16.5a1.7 1.7 0 0 1-2.4-2.4L15 7");
export const SendIcon = line("M12 19V5M6 11l6-6 6 6");
export const HistoryIcon = line("M4 12a8 8 0 1 0 3-6.2M4 4v5h5M12 8v4l3 2");
export const SwapIcon = line("M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4");
export const DragIcon = line("M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", 18, 3);
export const WarningIcon = line("M12 4l9 16H3zM12 10v5M12 18v.5");

/* Kinds of accounts, debts and files. */
export const CardIcon = icon(
  24,
  1.8,
  18,
  <>
    <rect x="3" y="6" width="18" height="13" rx="2" />
    <path d="M3 10h18" />
  </>
);
export const SavingsIcon = line("M12 4v10M8 10l4 4 4-4M5 19h14");
export const CashIcon = icon(
  24,
  1.8,
  18,
  <>
    <rect x="3" y="7" width="18" height="11" rx="2" />
    <circle cx="12" cy="12.5" r="2.5" />
  </>
);
export const InvestmentIcon = line("M4 17l5-5 4 3 7-8");
export const CoinIcon = icon(
  24,
  1.8,
  18,
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 8v8" />
  </>
);
export const PersonIcon = icon(
  24,
  1.8,
  18,
  <>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c1-4 4-5 7-5s6 1 7 5" />
  </>
);
export const PhoneIcon = icon(
  24,
  1.8,
  18,
  <>
    <rect x="7" y="3" width="10" height="18" rx="2" />
    <path d="M11 18h2" />
  </>
);
export const HomeIcon = line("M4 11l8-7 8 7M6 10v10h12V10");
export const LockIcon = line("M5 11h14v9H5zM8 11V8a4 4 0 018 0v3");
export const BankIcon = line("M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18", 22);
export const FileIcon = line("M7 3h7l5 5v13H7zM14 3v5h5");
export const ImageIcon = line("M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01");

/* Older names, still used by the pages. */
export const EditIcon = () => <PencilIcon />;
/** Points right; a button with aria-expanded="true" turns it down. */
export const ChevronIcon = ({ className }: { className?: string }) => <ChevronRightIcon className={cn("[[aria-expanded=true]>&]:rotate-90", className)} />;
