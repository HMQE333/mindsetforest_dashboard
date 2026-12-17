import { useState } from "react";

/**
 * A YouTube thumbnail that starts small (fast on lists) and can be loaded in full size on request.
 * Full size is 1280x720 when YouTube has it for this video; otherwise the 480x360 one, which exists for every video.
 */
export default function YoutubeThumb({ videoId, alt = "Video thumbnail" }: { videoId: string; alt?: string }) {
  const [level, setLevel] = useState<"small" | "max" | "hq">("small");
  const src = {
    small: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    max: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
    hq: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
  }[level];
  return (
    <div className="relative h-full w-full">
      <img
        key={src}
        src={src}
        alt={alt}
        className="w-full h-full object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => { if (level === "max") setLevel("hq"); }}
      />
      {level === "small" && (
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setLevel("max"); }}
          className="absolute bottom-1.5 right-1.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-black/90"
          title="Load a sharper picture"
        >
          HD
        </button>
      )}
    </div>
  );
}
