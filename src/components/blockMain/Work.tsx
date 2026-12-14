import { useState } from 'react';
import { Arrow } from './Arrow';
import { Photo } from './Photo';

const projects = [
  { name: 'An exercise in atmosphere.', client: 'FORM / ANNUAL GATHERING', type: 'Brand experience', year: '2025', detail: 'An industrial space, completely reimagined. A striking interplay of light, sound, and architecture brought 600 guests together for an unforgettable evening.', image: '/images/stage-production.png' },
  { name: 'A different point of view.', client: 'OBJECT / COLLECTION LAUNCH', type: 'Product launch', year: '2025', detail: 'A pared-back spatial concept that let the collection speak. Intimate staging, considered details, and a seamless guest journey, from first invitation to final impression.', image: 'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1400&q=85' },
  { name: 'Together, by design.', client: 'ASSEMBLY / CULTURAL PROGRAMME', type: 'Live experience', year: '2024', detail: 'A meeting place for ideas and people. We shaped a multi-day programme of talks, installations, and shared experiences around one simple idea: connection.', image: 'https://images.unsplash.com/photo-1475721027785-f74eccf877e2?auto=format&fit=crop&w=1400&q=85' },
];

export function Work() {
  const [showAll, setShowAll] = useState(false);
  const [selectedProject, setSelectedProject] = useState<number | null>(null);
  return (
    <section id="work" className="scroll-mt-8 border-t border-line bg-sand-light px-6 py-12 md:px-12 lg:px-16">
      <div className="mb-10 flex items-center justify-between gap-5">
        <div><p className="mb-5 text-xs tracking-[0.12em]">02 / SELECTED WORK</p><h2 className="text-4xl tracking-[-0.05em] md:text-5xl">Ideas, brought to life.</h2></div>
        <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={`site-link border-b border-primary text-sm`}>{showAll ? 'Show selected' : 'View all projects'} <Arrow diagonal /></button>
      </div>
      <div className="grid gap-x-7 gap-y-12 md:grid-cols-2">
        {projects.slice(0, showAll ? 3 : 2).map((project, index) => (
          <article key={project.name} className="min-w-0">
            <button onClick={() => setSelectedProject(selectedProject === index ? null : index)} aria-expanded={selectedProject === index} aria-label={`View ${project.client} project`} className="group block w-full text-left focus-visible:ring-2 focus-visible:ring-primary">
              <div className="relative overflow-hidden bg-sand-deep">
                <Photo src={project.image} alt={project.name} className="aspect-[1.46] w-full object-cover grayscale transition duration-700 group-hover:scale-[1.035]" />
                <span className="absolute right-5 bottom-5 flex h-11 w-11 items-center justify-center rounded-full bg-secondary text-accent-ink"><Arrow diagonal /></span>
              </div>
              <div className="mt-5 flex items-center justify-between gap-4 text-xs tracking-[0.06em] text-muted"><span>{project.client}</span><span>{project.year}</span></div>
              <h3 className="mt-2 text-2xl tracking-[-0.04em]">{project.name}</h3>
              <p className="mt-2 text-sm text-muted">{project.type}</p>
            </button>
            {selectedProject === index && <div className="mt-5 border-t border-line pt-5"><p className="max-w-lg text-sm leading-7 text-muted">{project.detail}</p><a href="/formulaire" className={`site-link mt-3 text-sm underline underline-offset-4`}>Create something with us <Arrow /></a></div>}
          </article>
        ))}
      </div>
    </section>
  );
}
