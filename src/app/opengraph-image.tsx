import { CARD_SIZE, shareCard } from "@/lib/share-card";

export const size = CARD_SIZE;
export const contentType = "image/png";
export const alt = "Is the bridge backed up? Live Surf City bridge drive times, cams and the best time to cross.";

export default function OpengraphImage() {
  return shareCard("Is the bridge backed up?", "Live Surf City bridge drive times, cams and the best time to cross.");
}
