// The symbols of paragraph markers (M14-6, docs/MARKERS.md §3): an own selection from Lucide (ISC).
import {
  Bookmark,
  BookOpen,
  Briefcase,
  CalendarDays,
  CircleHelp,
  Clock,
  Euro,
  Flag,
  Heart,
  House,
  Lightbulb,
  Link,
  type LucideIcon,
  Mail,
  MapPin,
  Phone,
  Quote,
  Square,
  SquareCheck,
  Star,
  TriangleAlert,
  User,
} from "lucide-react";
import type { MarkerSymbol } from "./markers";

export const MARKER_ICONS: Record<MarkerSymbol, LucideIcon> = {
  check: SquareCheck,
  star: Star,
  question: CircleHelp,
  idea: Lightbulb,
  bookmark: Bookmark,
  clock: Clock,
  alert: TriangleAlert,
  quote: Quote,
  flag: Flag,
  heart: Heart,
  pin: MapPin,
  phone: Phone,
  mail: Mail,
  euro: Euro,
  calendar: CalendarDays,
  user: User,
  home: House,
  briefcase: Briefcase,
  book: BookOpen,
  link: Link,
};

/** A marker's symbol; a checkable one shows as a box, ticked when done. */
export function MarkerIcon({
  symbol,
  checkable = false,
  done = false,
  size = 14,
}: {
  symbol: MarkerSymbol;
  checkable?: boolean;
  done?: boolean;
  size?: number;
}) {
  const Icon = checkable ? (done ? SquareCheck : Square) : MARKER_ICONS[symbol];
  return <Icon size={size} aria-hidden />;
}
