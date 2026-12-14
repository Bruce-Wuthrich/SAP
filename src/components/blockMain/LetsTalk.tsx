import { Arrow } from './Arrow';

export function LetsTalk() {
  return (
    <section className="bg-contact-surface text-secondary px-6 py-16 md:px-12 md:py-22 lg:px-16">
      <p className="mb-8 text-xs tracking-[0.12em]">HAVE SOMETHING IN MIND?</p>
      <a href="/formulaire" className="group flex min-h-11 items-center justify-between gap-6 focus-visible:ring-2 focus-visible:ring-secondary">
        <h2 className="text-[clamp(48px,7.5vw,112px)] leading-none tracking-[-0.065em]">Let’s make it happen.</h2>
        <Arrow diagonal className="h-10 w-10 transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 md:h-20 md:w-20" />
      </a>
      <p className="mt-8 text-sm text-white">Big ambitions. Small beginnings. It all starts with a conversation.</p>
    </section>
  );
}
