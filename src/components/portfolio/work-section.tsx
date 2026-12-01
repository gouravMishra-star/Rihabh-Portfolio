import WorkGallery from "@/components/work/work-gallery";

export default function WorkSection() {
  return (
    <section id="work" className="relative overflow-hidden">
      <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-cyan-300/20 to-transparent" />
      <WorkGallery caption="Modelled in ZBrush and groomed in Houdini." />
    </section>
  );
}
