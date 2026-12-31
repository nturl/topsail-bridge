import { CARD_SIZE, shareCard } from "@/lib/share-card";

export const size = CARD_SIZE;
export const contentType = "image/png";
export const alt = "When should you leave? Surf City bridge drive times by day and hour, measured since June.";

export default function OpengraphImage() {
  return shareCard("When should you leave?", "Surf City bridge drive times by day and hour, measured since June.");
}
