import { CARD_SIZE, shareCard } from "@/lib/share-card";

export const size = CARD_SIZE;
export const contentType = "image/png";
export const alt = "See the traffic first. Live cams on the roads to Topsail Island.";

export default function OpengraphImage() {
  return shareCard("See the traffic first.", "Live cams on the roads to Topsail Island.");
}
