import { createRoot } from "react-dom/client";
import { sharedAccessFromSearch } from "@/lib/share-link";
import "@/styles.css";

const root = document.getElementById("root");
const access = sharedAccessFromSearch(window.location.search);

if (root) {
  if (access) {
    root.textContent = "Открываем общий доступ…";
    void import("@/features/share/guest-share")
      .then(({ GuestShare }) => {
        createRoot(root).render(<GuestShare token={access.kind === "token" ? access.token : null} />);
      })
      .catch(() => {
        root.textContent = "Не удалось открыть общий доступ";
      });
  } else {
    void import("@/components/wishlist-app").then(({ WishlistApp }) => {
      createRoot(root).render(<WishlistApp />);
    });
  }
}
