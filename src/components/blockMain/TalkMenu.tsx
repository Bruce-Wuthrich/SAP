import { talkLinks } from '../header/Nav';

export function TalkMenu( { pageHash }: { pageHash: string } ) {
  return (
    <details
      className="relative hidden md:block"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}
    >
      <summary className={`site-link cursor-pointer list-none whitespace-nowrap text-sm [&::-webkit-details-marker]:hidden`}>
        Let’s talk
        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="m4 6 4 4 4-4" /></svg>
      </summary>
      <div className="absolute right-0 top-full z-20 mt-2 min-w-40 border border-line bg-sand-light p-2 shadow-lg">
        {talkLinks.map(({ label, href }) => (
          <a key={href} href={href} aria-current={pageHash === (href.includes('estimate') ? '#estimate' : '#contact') ? 'page' : undefined} className={`site-link flex px-3 text-sm hover:bg-sand-deep`} onClick={event => {
            const disclosure = event.currentTarget.closest('details');
            if (disclosure) {
              disclosure.open = false;
              disclosure.querySelector('summary')?.focus();
            }
          }}>{label}</a>
        ))}
      </div>
    </details>
  );
}
