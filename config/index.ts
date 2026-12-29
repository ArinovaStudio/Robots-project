import {
  LayoutDashboard,
  Users,
  AlertCircle,
  ShieldCheck,
  Bell,
  Upload,
  Search
} from "lucide-react";

export const navItems = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", href: "/admin", icon: LayoutDashboard },
      { label: "Verification Requests", href: "/admin/verifications", icon: ShieldCheck },
      { label: "Users", href: "/admin/users", icon: Users },
      { label: "Scrape", href: "/admin/scrape", icon: Search },
      { label: "Import Companies", href: "/admin/import", icon: Upload },
      { label: "Reports", href: "/admin/reports", icon: AlertCircle },
      { label: "Notifications", href: "/admin/notifications", icon: Bell },
    ],
  },
];
