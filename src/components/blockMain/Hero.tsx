import { Arrow } from './Arrow';
import { Photo } from './Photo';

export function Hero() {
  return (
    <section className="relative isolate flex min-h-[38rem] flex-col bg-stone-900 px-6 pt-12 text-white md:min-h-[44rem] md:px-12 md:pt-16 lg:px-16 lg:pt-18" aria-labelledby="hero-heading">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <Photo src="/images/stage-production.png" alt="" className="h-full w-full object-cover object-center" />
        <div className="absolute inset-0 hero-overlay" />
      </div>
      <div className="mb-8 flex items-center gap-2.5 text-sm tracking-[0.12em]">
        <span className="h-1.5 w-1.5 rounded-full bg-secondary" /> INDEPENDENT EVENT PRODUCTION STUDIO
      </div>
      <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
        <h1 id="hero-heading" className="hero-heading text-[clamp(60px,7.7vw,122px)] leading-[0.99] font-normal tracking-[-0.045em]">
          Made to happen.<br /><span className="decoration-secondary underline decoration-[0.035em] underline-offset-[0.12em]">Built to be felt.</span>
        </h1>
        <div className="max-w-70 pb-1 lg:mb-1">
          <p className="text-sm leading-relaxed">We turn ideas into experiences.<br />Thoughtfully designed. Precisely produced.<br />Remembered long after.</p>
          <a href="/#work" className="mt-5 inline-flex min-h-11 items-center gap-3 border-b border-white pb-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Discover our work <Arrow diagonal /></a>
        </div>
      </div>
      <div className="mt-auto flex items-end justify-between gap-4 pt-36 pb-6">
        <div><p className="mb-2 text-sm tracking-[0.13em] text-secondary">FROM VISION TO REALITY</p><p className="text-lg tracking-tight">Extraordinary is in the details.</p></div>
        <a href="/#work" aria-label="Explore our projects" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/70 hover:bg-white hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"><Arrow diagonal /></a>
      </div>
      <div className="flex flex-wrap justify-between gap-3 border-t border-white/50 py-4 text-sm tracking-[0.07em]"><span>CONCEPT. CRAFT. CONNECTION.</span><span>BASED IN EUROPE. WORKING EVERYWHERE.</span></div>
    </section>
  );
}
