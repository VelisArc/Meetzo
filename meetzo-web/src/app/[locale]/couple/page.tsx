import type { Metadata } from "next";
import CoupleSpace from "@/components/CoupleSpace";

export const metadata: Metadata = {
  title: "Couple Space | Meetzo",
  description: "A private space for memories, milestones, shared goals and weekly check-ins.",
};

export default function CouplePage() {
  return <CoupleSpace />;
}
