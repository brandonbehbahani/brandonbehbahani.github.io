import { EDUCATION, EXPERIENCE } from "@/data/experience";
import { ExperienceTimeline } from "./ExperienceTimeline";

export function ExperienceSection() {
  return (
    <section
      id="experience"
      className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl">
        <ExperienceTimeline entries={EXPERIENCE} education={EDUCATION} />
      </div>
    </section>
  );
}
