import { Arrow } from '../blockMain/Arrow';

export function Footer() {
  return (
    <footer className="flex flex-col justify-between gap-8 border-t-[2rem] border-[#56081f] bg-sand-deep px-6 py-9 md:flex-row md:items-center md:px-12 lg:px-16 dark:border-[#161e36] dark:bg-[#1b233f]">
  <a
    href="/"
    className="site-link text-3xl font-semibold tracking-[-2px] dark:text-white"
    aria-label="SAP back to top"
  >
    SAP®
  </a>

  <p className="text-xs text-muted dark:text-[#d7d9e2]">
    © {new Date().getFullYear()} SAP Studio. Thoughtfully made.
  </p>

  <a
    href="mailto:hello@forma.studio"
    className="site-link text-sm dark:text-white"
  >
    hello@forma.studio <Arrow diagonal />
  </a>
</footer>
  );
}
