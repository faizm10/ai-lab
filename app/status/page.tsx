import { redirect } from "next/navigation";

export default function LegacyStatus() {
  redirect("/labs/citypulse/status");
}
