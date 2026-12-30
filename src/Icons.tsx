import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "today"
  | "students"
  | "agenda"
  | "finance"
  | "more"
  | "documents"
  | "sun"
  | "moon"
  | "monitor"
  | "present"
  | "absent"
  | "reviews"
  | "makeups"
  | "logout"
  | "add"
  | "close"
  | "collapse"
  | "expand";

const paths: Record<IconName, ReactNode> = {
  today: <><rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M7.5 2.5v4M16.5 2.5v4M3 9.5h18M8 13h3v3H8z" /></>,
  students: <><path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-1.8a4.2 4.2 0 0 0-3-4M16 3.2a4 4 0 0 1 0 7.6" /></>,
  agenda: <><rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M7.5 2.5v4M16.5 2.5v4M3 9.5h18M8 13h3M8 17h3M14 13h3M14 17h3" /></>,
  finance: <><rect x="3" y="5" width="18" height="15" rx="2.5" /><path d="M3 9h18M7 15h3M16 13v4M14 15h4" /><path d="M6 5V3h12v2" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  documents: <><path d="M13 2.8H6a2 2 0 0 0-2 2v14.4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z" /><path d="M13 2.8V10h7M8 14h8M8 17.5h8" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
  moon: <path d="M20.7 15.2A8.8 8.8 0 0 1 8.8 3.3 9 9 0 1 0 20.7 15.2Z" />,
  monitor: <><rect x="3" y="3.5" width="18" height="13" rx="2" /><path d="M8 21h8M12 16.5V21" /></>,
  present: <><circle cx="9" cy="7" r="4" /><path d="M2.5 21v-1.5A4.5 4.5 0 0 1 7 15h4a4.5 4.5 0 0 1 3.4 1.6M15 19l2.3 2.3L22 16.5" /></>,
  absent: <><circle cx="9" cy="7" r="4" /><path d="M2.5 21v-1.5A4.5 4.5 0 0 1 7 15h4a4.5 4.5 0 0 1 3.4 1.6M16 17l5 5m0-5-5 5" /></>,
  reviews: <><path d="M14 2.8H6a2 2 0 0 0-2 2v14.4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z" /><path d="M14 2.8V10h6M8 14h2M8 17.5h2M14 15l1.5 1.5L19 13" /></>,
  makeups: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3" /></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
  add: <path d="M12 5v14M5 12h14" />,
  close: <path d="m18 6-12 12M6 6l12 12" />,
  collapse: <><path d="M14 4h6a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-6M10 8l-4 4 4 4M6 12h9" /></>,
  expand: <><path d="M10 4H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h6M14 8l4 4-4 4M18 12H9" /></>,
};

export default function Icon({
  name,
  size = 20,
  ...props
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
