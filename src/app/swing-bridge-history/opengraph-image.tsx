import { CARD_SIZE, shareCard } from "@/lib/share-card";

export const size = CARD_SIZE;
export const contentType = "image/png";
export const alt = "What happened to the swing bridge? Surf City, NC. Opened in 1955, replaced in 2018.";

export default function OpengraphImage() {
  return shareCard("What happened to the swing bridge?", "Surf City, NC. Opened in 1955, replaced in 2018.");
}
