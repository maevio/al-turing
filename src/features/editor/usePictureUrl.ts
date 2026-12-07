// The address to show a stored picture from: workspace and profile pictures, covers, gallery cards.
import { useEffect, useState } from "react";
import { attachmentHash, resolveFileUrl } from "./attachments";

/**
 * An attachment's display address, once known; a data address (a profile's picture) as it is. Any
 * other address gives nothing: the app never loads pictures from the web.
 */
export function usePictureUrl(url: string | null): string | null {
  const direct = url?.startsWith("data:image/") ? url : null;
  const [resolved, setResolved] = useState<{ url: string; display: string } | null>(null);
  useEffect(() => {
    if (!url || attachmentHash(url) === null) return;
    let current = true;
    resolveFileUrl(url).then(
      (display) => {
        if (current && display) setResolved({ url, display });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [url]);
  if (direct) return direct;
  return resolved && resolved.url === url ? resolved.display : null;
}
