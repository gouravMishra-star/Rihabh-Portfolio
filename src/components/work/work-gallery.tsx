"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { workImages } from "./work-images";
import type { WorkCommand } from "./work-canvas";

// three.js needs the browser, so skip SSR
const WorkCanvas = dynamic(() => import("./work-canvas"), { ssr: false });

export default function WorkGallery({ caption }: { caption?: string }) {
  // `index` only drives the highlighted button; the canvas decides what shows.
  const [index, setIndex] = useState(0);
  const [command, setCommand] = useState<WorkCommand>();
  const nextId = useRef(0);

  return (
    <div className="flex w-full flex-col items-center">
      {/* Full-width stage, 80vh tall */}
      <div className="h-[80svh] w-full">
        <WorkCanvas command={command} onIndexChange={setIndex} />
      </div>

      {caption && (
        <p className="mt-6 px-4 text-center text-base font-light text-gray-400 sm:text-lg">
          {caption}
        </p>
      )}

      <div className="mt-6 mb-10 flex gap-2">
        {workImages.map((img, i) => (
          <button
            key={img.src}
            type="button"
            onClick={() => setCommand({ index: i, id: nextId.current++ })}
            aria-label={`Show image ${i + 1}`}
            aria-pressed={i === index}
            className={`font-timecode text-[11px] uppercase tracking-widest rounded-full border px-3 py-1 transition-colors ${
              i === index
                ? "border-cyan-300/60 text-cyan-200"
                : "border-white/10 text-gray-400 hover:text-white"
            }`}
          >
            {String(i + 1).padStart(2, "0")}
          </button>
        ))}
      </div>
    </div>
  );
}
