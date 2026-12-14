import { useState } from 'react';
import { Nav } from './Nav';
import { TalkMenu } from '../blockMain/TalkMenu';

export function Header({ darkMode, onToggleTheme, pageHash }: { darkMode: boolean; onToggleTheme: () => void; pageHash: string }) {
  const [openForHash, setOpenForHash] = useState<string | null>(null);
  const menuOpen = openForHash === pageHash;
  return (
    <>
    <header className="mx-6 flex min-h-26 items-center justify-between gap-3 border-b border-line md:mx-12 lg:mx-16">
      <a href="/" aria-label="SAP home" className={`site-link text-[35px] font-semibold tracking-[-2px]`}>SAP<span className="-ml-3 self-start pt-2 text-lg">®</span></a>
      <Nav pageHash={pageHash} />
      <div className="flex items-center gap-3 md:gap-6">
        <TalkMenu pageHash={pageHash} />
        <button
          type="button"
          aria-label="Dark mode"
          aria-pressed={darkMode}
          onClick={onToggleTheme}
          className={`site-link rounded-full border border-line px-3 text-sm hover:bg-sand-deep`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4 shrink-0" aria-hidden="true">
            {darkMode ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></> : <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />}
          </svg>
          {darkMode ? 'Light' : 'Dark'}
        </button>
        <button aria-label="Toggle navigation" aria-expanded={menuOpen} onClick={() => setOpenForHash(menuOpen ? null : pageHash)} className={`site-link px-2 text-sm md:hidden`}>{menuOpen ? 'Close −' : 'Menu +'}</button>
      </div>
    </header>
      {menuOpen && <Nav mobile pageHash={pageHash} onNavigate={() => setOpenForHash(null)} />}
    </>
  );
}
