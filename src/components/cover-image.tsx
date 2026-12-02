import { useEffect, useState } from "react";
import { getPhotoBlob } from "@/database/wishlist-db";

export function CoverImage({ src, className }: { src: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(src.startsWith("idb:") ? null : src);

  useEffect(() => {
    if (!src.startsWith("idb:")) {
      setUrl(src);
      return;
    }
    let alive = true;
    let objectUrl = "";
    void getPhotoBlob(src).then((blob) => {
      if (!alive || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (!url) return null;
  return <img src={url} alt="" className={className} />;
}
