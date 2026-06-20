import { redirect } from "next/navigation";

export default function RoomCategoriesPage() {
  redirect("/settings?section=categories");
}
