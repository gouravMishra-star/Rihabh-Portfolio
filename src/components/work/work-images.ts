/**
 * Images under /public/Rishabh_Work.
 * File names are URL-safe (no spaces/parentheses) so they load reliably
 * with TextureLoader / next/image / any fetch.
 * All are 1440x1440 sRGB WebP (no alpha).
 */
export interface WorkImage {
  src: string;
  width: number;
  height: number;
  alt: string;
}

const alt =
  "Pinapee, a character modelled in ZBrush with Houdini grooming";

export const workImages: WorkImage[] = [
  { src: "/Rishabh_Work/pinapee-01.webp", width: 1440, height: 1440, alt },
  { src: "/Rishabh_Work/pinapee-02.webp", width: 1440, height: 1440, alt },
  { src: "/Rishabh_Work/pinapee-03.webp", width: 1440, height: 1440, alt },
];

export const workImageSrcs = workImages.map((i) => i.src);
