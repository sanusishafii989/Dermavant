import {
  Activity,
  Calendar,
  ClipboardList,
  Headphones,
  History,
  LayoutDashboard,
  MessageSquare,
  Package,
  Pill,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  Users,
  Wallet,
} from "lucide-react";
import type { SidebarLink } from "@/components/ui/Sidebar";

export const patientNavLinks: SidebarLink[] = [
  { href: "/patient/dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: "/patient/dashboard/start-ai-consultation", label: "Clinical AI Suite", mobileLabel: "AI Triage", icon: <Activity className="h-4 w-4" /> },
  { href: "/patient/dashboard/book-specialist", label: "Book Specialist", mobileLabel: "Doctors", icon: <Calendar className="h-4 w-4" /> },
  { href: "/patient/pharmacy", label: "E-Pharmacy", mobileLabel: "Pharmacy", icon: <Pill className="h-4 w-4" /> },
  { href: "/patient/orders", label: "My Orders", icon: <ShoppingBag className="h-4 w-4" /> },
  { href: "/patient/consultation", label: "Consultation", icon: <Stethoscope className="h-4 w-4" /> },
  { href: "/patient/dashboard/wallet", label: "Wallet", icon: <Wallet className="h-4 w-4" /> },
  { href: "/patient/dashboard/medical-history", label: "Medical History", icon: <History className="h-4 w-4" /> },
  { href: "/patient/support", label: "Support", icon: <Headphones className="h-4 w-4" /> },
  { href: "/patient/profile", label: "Profile", icon: <Settings className="h-4 w-4" /> },
];

export const doctorNavLinks: SidebarLink[] = [
  { href: "/doctor/dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: "/doctor/appointments", label: "Appointments", mobileLabel: "Visits", icon: <Calendar className="h-4 w-4" /> },
  { href: "/doctor/wallet", label: "Wallet", icon: <Wallet className="h-4 w-4" /> },
  { href: "/doctor/research-chat", label: "Research Chat", mobileLabel: "AI Notes", icon: <MessageSquare className="h-4 w-4" /> },
  { href: "/doctor/support", label: "Support", icon: <Headphones className="h-4 w-4" /> },
  { href: "/doctor/kyc", label: "Verification", icon: <ShieldCheck className="h-4 w-4" /> },
  { href: "/doctor/profile", label: "Profile", icon: <Settings className="h-4 w-4" /> },
];

export const pharmacyNavLinks: SidebarLink[] = [
  { href: "/pharmacy/dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: "/pharmacy/catalogue", label: "Catalogue", icon: <Package className="h-4 w-4" /> },
  { href: "/pharmacy/orders", label: "Orders", icon: <ClipboardList className="h-4 w-4" /> },
  { href: "/pharmacy/wallet", label: "Wallet", icon: <Wallet className="h-4 w-4" /> },
  { href: "/pharmacy/support", label: "Support", icon: <Headphones className="h-4 w-4" /> },
  { href: "/pharmacy/kyc", label: "Verification", icon: <ShieldCheck className="h-4 w-4" /> },
  { href: "/pharmacy/profile", label: "Profile", icon: <Settings className="h-4 w-4" /> },
];

export const adminNavLinks: SidebarLink[] = [
  { href: "/admin/dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: "/admin/wallet", label: "Wallet", icon: <Wallet className="h-4 w-4" /> },
  { href: "/admin/users", label: "Users", icon: <Users className="h-4 w-4" /> },
  { href: "/admin/support", label: "Support", icon: <Headphones className="h-4 w-4" /> },
  { href: "/admin/audit-logs", label: "Audit Logs", icon: <Shield className="h-4 w-4" /> },
  { href: "/admin/profile", label: "Profile", icon: <Settings className="h-4 w-4" /> },
];
