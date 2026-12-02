import type { Metadata } from "next";

// The operator screen is not linked from anywhere public and must never appear in search results.
export const metadata: Metadata = {
  title: "Operator | WebMasterStudio",
  robots: { index: false, follow: false },
};

export default function OperatorLayout({ children }: { children: React.ReactNode }) {
  return children;
}
