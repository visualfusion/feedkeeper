import type { ComponentType } from "react";
import {
  Activity,
  Atom,
  BadgeDollarSign,
  BadgeEuro,
  BadgeJapaneseYen,
  BadgePoundSterling,
  Banknote,
  BedDouble,
  Bell,
  Bike,
  Binoculars,
  BookOpen,
  Bookmark,
  Briefcase,
  Brush,
  Building2,
  Camera,
  Car,
  ChartBar,
  ChartPie,
  Code2,
  Coffee,
  Cpu,
  CreditCard,
  Crown,
  Drama,
  Droplet,
  Earth,
  Film,
  Flag,
  FlagTriangleRight,
  Flame,
  FlaskConical,
  Folder,
  Footprints,
  Gamepad2,
  Globe,
  Guitar,
  Hand,
  HardDrive,
  Headphones,
  Heart,
  Home,
  Image,
  Inbox,
  KeyRound,
  Keyboard,
  Landmark,
  Laptop,
  LayoutGrid,
  Leaf,
  Library,
  Lightbulb,
  Lock,
  Map as MapIcon,
  MapPin,
  BriefcaseMedical,
  Megaphone,
  MemoryStick,
  MessageSquareQuote,
  MessagesSquare,
  Monitor,
  MoonStar,
  Mountain,
  MountainSnow,
  Music,
  Network,
  Newspaper,
  Palette,
  PawPrint,
  PersonStanding,
  Plane,
  Printer,
  Radio,
  Sailboat,
  Scale,
  ScrollText,
  Server,
  Shield,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Tablet,
  Tag,
  Terminal,
  TestTube2,
  Ticket,
  Trees,
  TrendingDown,
  TrendingUp,
  Trophy,
  Tv,
  Users,
  UsersRound,
  Watch,
  Waves,
  Wifi,
  Wine,
  Zap,
  Utensils,
  Podcast,
} from "lucide-react";

type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/** Monochrome FeedKeeper aperture mark matching the native `feedkeeper.logo` custom symbol. */
function FeedKeeperLogoIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 686 685" fill="currentColor" aria-hidden="true">
      <g transform="matrix(1,0,0,1,-1384.252,-1370.619)">
        <path d="M1817.97,1751.27C1820.2,1745.13 1823.24,1728.46 1823.45,1726.79C1824.89,1735.29 1826.18,1744.98 1826.18,1754.13C1826.18,1875.81 1726.39,1974.6 1604.72,1974.6C1483.04,1974.6 1384.25,1875.81 1384.25,1754.13C1384.25,1726.37 1389.4,1699.79 1398.79,1675.31C1412.13,1784.24 1505.08,1868.73 1617.6,1868.73C1702.42,1868.73 1793.28,1823.63 1817.97,1751.27Z" />
        <path d="M1796.27,1649.4C1795.92,1648.73 1794.98,1648.14 1794.62,1647.47C1855.11,1686.24 1898.03,1758.06 1898.03,1833.88C1898.03,1955.62 1798.06,2054.64 1676.32,2054.64C1591.66,2054.64 1518,2006.6 1481.03,1936.53C1516.35,1960.56 1560.11,1973.52 1606.01,1973.52C1727.75,1973.52 1823.24,1876.01 1825.54,1754.28C1825.71,1745.17 1824.94,1735.93 1823.45,1726.72C1823.72,1723.75 1823.86,1720.74 1823.86,1717.69C1823.86,1691.2 1813.35,1667.13 1796.27,1649.4Z" />
        <path d="M1724.94,1619.07C1722.85,1619.07 1718.26,1619.17 1718.26,1619.17C1737.83,1613.48 1762.12,1609.66 1783.52,1609.66C1905.26,1609.66 2004.09,1708.49 2004.09,1830.23C2004.09,1951.96 1905.26,2050.79 1783.52,2050.79C1767.87,2050.79 1751.09,2048.86 1736.35,2045.75C1828.11,2019.04 1896.75,1934.57 1896.75,1834.23C1896.75,1760.29 1858.54,1695.18 1801.58,1655.38C1783.44,1633.22 1755.83,1619.07 1724.94,1619.07Z" />
        <path d="M1645.64,1658.76C1645.08,1659.19 1644.53,1659.62 1643.99,1660.06C1677.52,1580.84 1757.4,1524.68 1848.14,1524.68C1970.2,1524.68 2069.29,1623.78 2069.29,1745.83C2069.29,1816.22 2036.34,1878.97 1985.03,1919.48C1996.79,1892.47 2003.31,1862.68 2003.31,1831.37C2003.31,1709.32 1904.21,1610.22 1782.16,1610.22C1761.61,1610.22 1741.5,1613.4 1722.36,1619.11C1690.97,1619.91 1663.2,1635.32 1645.64,1658.76Z" />
        <path d="M1628.34,1738.99C1628.31,1740.02 1628.29,1741.05 1628.27,1742.09C1612.4,1711.63 1602.76,1677.35 1602.76,1640.66C1602.76,1518.86 1701.64,1419.97 1823.45,1419.97C1945.25,1419.97 2044.14,1518.86 2044.14,1640.66C2044.14,1641.81 2044.13,1642.95 2044.11,1644.11C2007.3,1573.45 1933.38,1525.36 1848.26,1525.36C1757.57,1525.36 1679.97,1579.8 1646.23,1657.98C1633.55,1674.56 1626.02,1695.26 1626.02,1717.69C1626.02,1725.01 1626.82,1732.13 1628.34,1738.99Z" />
        <path d="M1679.46,1805.28L1679.89,1805.66C1582.08,1783.16 1508.55,1695.63 1508.55,1591.02C1508.55,1469.38 1607.31,1370.62 1728.95,1370.62C1784.81,1370.62 1835.9,1391.92 1874.75,1426.21C1858.81,1422.55 1842.07,1420.5 1825.04,1420.5C1703.4,1420.5 1604.74,1518.89 1604.74,1640.53C1604.74,1676.07 1613.31,1709.61 1628.41,1739.31C1634.86,1768.04 1653.91,1792.06 1679.46,1805.28Z" />
      </g>
    </svg>
  );
}

/** Lucide-styled desk globe icon for `globe.desk`. */
function GlobeDeskIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="10" r="6" />
      <path d="M12 4a10 10 0 0 1 0 12" />
      <path d="M6.5 10h11" />
      <path d="M17.5 4.5a7.8 7.8 0 0 1-11 11" />
      <path d="M12 17.8V21" />
      <path d="M8 21h8" />
    </svg>
  );
}

const SYMBOL_MAP: Record<string, IconComponent> = {
  "feedkeeper.logo": FeedKeeperLogoIcon,
  "square.grid.2x2": LayoutGrid,
  "newspaper": Newspaper,
  "globe": Globe,
  "globe.europe.africa": Earth,
  "globe.americas": Earth,
  "globe.asia.australia": Earth,
  "globe.central.south.asia": Earth,
  "globe.desk": GlobeDeskIcon,
  "bubble.left.and.bubble.right": MessagesSquare,
  "megaphone": Megaphone,
  "antenna.radiowaves.left.and.right": Podcast,
  "radio": Radio,
  "tv": Tv,
  "quote.bubble": MessageSquareQuote,
  "star": Star,
  "bookmark": Bookmark,
  "tray.full": Inbox,
  "tag": Tag,
  "bell": Bell,

  "laptopcomputer": Laptop,
  "desktopcomputer": Monitor,
  "macbook.and.iphone": Laptop,
  "iphone": Smartphone,
  "ipad": Tablet,
  "applewatch": Watch,
  "cpu": Cpu,
  "memorychip": MemoryStick,
  "terminal": Terminal,
  "chevron.left.forwardslash.chevron.right": Code2,
  "gamecontroller": Gamepad2,
  "network": Network,
  "server.rack": Server,
  "externaldrive": HardDrive,
  "keyboard": Keyboard,
  "printer": Printer,
  "headphones": Headphones,
  "wifi": Wifi,
  "lock": Lock,
  "key": KeyRound,

  "atom": Atom,
  "flask": FlaskConical,
  "testtube.2": TestTube2,
  "leaf": Leaf,
  "bolt": Zap,
  "mountain.2": Mountain,
  "sun.max": Sun,
  "moon.stars": MoonStar,
  "sparkles": Sparkles,
  "waveform.path.ecg": Activity,
  "binoculars": Binoculars,
  "tree": Trees,
  "flame": Flame,
  "drop": Droplet,

  "film": Film,
  "music.note": Music,
  "guitars": Guitar,
  "camera": Camera,
  "paintbrush": Brush,
  "paintpalette": Palette,
  "theatermasks": Drama,
  "book": BookOpen,
  "books.vertical": Library,
  "scroll": ScrollText,
  "photo": Image,
  "ticket": Ticket,
  "lightbulb": Lightbulb,

  "chart.line.uptrend.xyaxis": TrendingUp,
  "chart.line.downtrend.xyaxis": TrendingDown,
  "chart.bar.xaxis": ChartBar,
  "chart.pie": ChartPie,
  "dollarsign.circle": BadgeDollarSign,
  "eurosign.circle": BadgeEuro,
  "yensign.circle": BadgeJapaneseYen,
  "sterlingsign.circle": BadgePoundSterling,
  "briefcase": Briefcase,
  "building.2": Building2,
  "creditcard": CreditCard,
  "banknote": Banknote,
  "cart": ShoppingCart,
  "bag": ShoppingBag,

  "building.columns": Landmark,
  "flag": Flag,
  "flag.2.crossed": FlagTriangleRight,
  "person.2": Users,
  "person.3": UsersRound,
  "hand.raised": Hand,
  "scale.3d": Scale,
  "crown": Crown,
  "shield": Shield,
  "map": MapIcon,
  "mappin.and.ellipse": MapPin,

  "figure.run": Footprints,
  "figure.walk": PersonStanding,
  "figure.hiking": MountainSnow,
  "sportscourt": Trophy,
  "figure.pool.swim": Waves,
  "sailboat": Sailboat,
  "bicycle": Bike,
  "car": Car,
  "airplane": Plane,
  "house": Home,
  "bed.double": BedDouble,
  "fork.knife": Utensils,
  "cup.and.saucer": Coffee,
  "wineglass": Wine,
  "heart": Heart,
  "cross.case": BriefcaseMedical,
  "tshirt": Shirt,
  "pawprint": PawPrint,
};

export const PRIMARY_SECTION_ICONS: string[] = [
  "square.grid.2x2", "newspaper", "globe", "laptopcomputer", "atom",
  "chart.line.uptrend.xyaxis", "building.columns", "film", "fork.knife", "heart",
];

export interface SectionIconCategory {
  id: string;
  titleKey: string;
  icons: string[];
}

export const SECTION_ICON_CATEGORIES: SectionIconCategory[] = [
  {
    id: "news",
    titleKey: "feeds.iconCategories.news",
    icons: [
      "square.grid.2x2", "newspaper", "globe",
      "globe.europe.africa",
      "bubble.left.and.bubble.right", "megaphone", "antenna.radiowaves.left.and.right", "radio", "tv",
      "quote.bubble", "star", "bookmark", "tray.full", "tag", "bell", "feedkeeper.logo",
    ],
  },
  {
    id: "tech",
    titleKey: "feeds.iconCategories.tech",
    icons: [
      "laptopcomputer", "desktopcomputer", "iphone", "ipad", "applewatch", "cpu", "memorychip",
      "terminal", "chevron.left.forwardslash.chevron.right", "gamecontroller", "network", "server.rack",
      "externaldrive", "keyboard", "printer", "headphones", "wifi", "lock", "key",
    ],
  },
  {
    id: "science",
    titleKey: "feeds.iconCategories.science",
    icons: [
      "atom", "flask", "testtube.2", "leaf", "bolt", "mountain.2", "sun.max", "moon.stars",
      "sparkles", "waveform.path.ecg", "binoculars", "tree", "flame", "drop",
    ],
  },
  {
    id: "culture",
    titleKey: "feeds.iconCategories.culture",
    icons: [
      "film", "music.note", "guitars", "camera", "paintbrush", "paintpalette", "theatermasks",
      "book", "books.vertical", "scroll", "photo", "ticket", "lightbulb",
    ],
  },
  {
    id: "business",
    titleKey: "feeds.iconCategories.business",
    icons: [
      "chart.line.uptrend.xyaxis", "chart.line.downtrend.xyaxis", "chart.bar.xaxis", "chart.pie",
      "dollarsign.circle", "eurosign.circle", "yensign.circle", "sterlingsign.circle",
      "briefcase", "building.2", "creditcard", "banknote", "cart", "bag",
    ],
  },
  {
    id: "politics",
    titleKey: "feeds.iconCategories.politics",
    icons: [
      "building.columns", "flag", "flag.2.crossed", "person.2", "person.3", "hand.raised",
      "scale.3d", "crown", "shield", "map", "mappin.and.ellipse",
      "globe.desk",
    ],
  },
  {
    id: "lifestyle",
    titleKey: "feeds.iconCategories.lifestyle",
    icons: [
      "figure.run", "figure.walk", "figure.hiking", "sportscourt", "figure.pool.swim",
      "sailboat", "bicycle", "car", "airplane", "house", "bed.double", "fork.knife",
      "cup.and.saucer", "wineglass", "heart", "cross.case", "tshirt", "pawprint",
    ],
  },
];

const SEARCH_KEYWORDS: Record<string, string> = {
  "feedkeeper.logo": "feedkeeper logo app",
  "newspaper": "zeitung nachrichten news press",
  "globe": "world welt erde globus earth",
  "globe.americas": "world welt erde globus earth americas amerika usa",
  "globe.europe.africa": "world welt erde globus earth europe europa afrika africa eu americas amerika usa asia asien australien australia indien india",
  "globe.asia.australia": "world welt erde globus earth asia asien australien australia",
  "globe.central.south.asia": "world welt erde globus earth asia asien indien india",
  "globe.desk": "globus desk school schule welt erde",
  "map": "karte map navigation landkarte",
  "flag": "flagge fahne flag",
  "flag.2.crossed": "flaggen fahnen flags",
  "building.columns": "politik politics staat parliament bundestag regierung government",
  "scale.3d": "justiz recht law justice gericht",
  "shield": "sicherheit security shield schutz",
  "crown": "monarchie royal crown krone",
  "laptopcomputer": "macbook laptop computer pc tech technik",
  "desktopcomputer": "imac desktop computer pc mac",
  "iphone": "iphone apple handy smartphone mobile telefon phone",
  "ipad": "ipad tablet apple",
  "applewatch": "watch uhr smartwatch apple",
  "cpu": "prozessor processor chip hardware",
  "memorychip": "speicher memory ram chip",
  "terminal": "terminal console shell code befehlszeile developer",
  "chevron.left.forwardslash.chevron.right": "code development entwicklung programmieren",
  "gamecontroller": "gaming spiel spiele controller",
  "network": "netzwerk network lan internet web",
  "server.rack": "server cloud hosting datacenter",
  "headphones": "kopfhoerer headphones audio musik music podcast",
  "atom": "atom physik science wissenschaft quantum",
  "flask": "labor chemie chemistry science experiment",
  "testtube.2": "reagenzglas labor chemie test science",
  "leaf": "natur nature umwelt pflanze biology bio",
  "tree": "wald baum tree nature natur",
  "bolt": "energie strom blitz energy power electricity",
  "mountain.2": "berge mountain wandern natur travel alpen",
  "moon.stars": "mond sterne astronomy weltraum space nacht night",
  "sparkles": "ki ai magic stars funkeln intelligence",
  "film": "kino movie film cinema video streaming",
  "music.note": "musik music song audio sound",
  "guitars": "gitarre guitar musik rock",
  "camera": "kamera foto photography photo",
  "paintbrush": "kunst malen art painting design",
  "paintpalette": "design farben palette kunst art",
  "book": "buch book lesen literature literatur",
  "books.vertical": "buecher books bibliothek",
  "chart.line.uptrend.xyaxis": "boerse aktien finance wirtschaft kurs money trend",
  "chart.line.downtrend.xyaxis": "baisse verlust finance chart trend",
  "chart.bar.xaxis": "statistik chart diagramm",
  "dollarsign.circle": "dollar geld money us waehrung currency",
  "eurosign.circle": "euro geld money waehrung currency europa",
  "yensign.circle": "yen geld money waehrung currency japan",
  "sterlingsign.circle": "pfund pound money waehrung uk",
  "briefcase": "arbeit business karriere job aktentasche",
  "figure.run": "laufen sport joggen running fitness",
  "figure.walk": "gehen wandern spazieren walk",
  "figure.hiking": "wandern outdoor trekking mountain berge",
  "figure.pool.swim": "schwimmen swim pool sport",
  "sportscourt": "stadion fussball basketball tennis sport soccer",
  "bicycle": "fahrrad bike radsport cycling",
  "car": "auto car motor mobilitaet travel",
  "airplane": "flugzeug flight reisen travel flug",
  "fork.knife": "essen restaurant food gastro kochen gourmet",
  "wineglass": "wein bar drink getraenk wine gastro bistro",
  "heart": "gesundheit health fitness liebe",
  "pawprint": "tiere pets hund katze dog cat tierwelt fauna",
};

export function matchesSectionIcon(symbol: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (symbol.toLowerCase().includes(q)) return true;
  const keywords = SEARCH_KEYWORDS[symbol];
  return Boolean(keywords && keywords.includes(q));
}

export function SectionIcon({
  symbol,
  className = "h-4 w-4 shrink-0",
}: {
  symbol?: string | null;
  className?: string;
}) {
  const normalized = symbol?.trim().toLowerCase();
  const Icon = normalized ? (SYMBOL_MAP[normalized] ?? Folder) : Folder;
  return <Icon className={className} aria-hidden="true" />;
}
