export const talkLinks = [
  { label: 'Contact', href: '/formulaire' },
  { label: 'Estimate', href: '/formulaire?estimate' },
] as const;
const nav = ['Work', 'Approach', 'Services'];

export function Nav({ mobile = false, pageHash, onNavigate }: { mobile?: boolean; pageHash: string; onNavigate?: () => void }) {
  if (mobile) return (
    <nav aria-label="Mobile navigation" className="mx-6 flex flex-col border-b border-line py-4 md:hidden">
      {nav.map(item => <a className="site-link" key={item} href={`/#${item.toLowerCase()}`} onClick={onNavigate}>{item}</a>)}
      {talkLinks.map(({ label, href }) => <a className="site-link" key={href} href={href} aria-current={pageHash === (href.includes('estimate') ? '#estimate' : '#contact') ? 'page' : undefined} onClick={onNavigate}>{label}</a>)}
    </nav>
  );
  return (
    <nav aria-label="Main navigation" className="hidden items-center gap-10 md:flex">
      {nav.map(item => <a key={item} href={`/#${item.toLowerCase()}`} className="site-link text-sm hover:underline underline-offset-4">{item}</a>)}
    </nav>
  );
}
