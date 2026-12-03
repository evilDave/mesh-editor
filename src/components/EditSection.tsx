export type EditSectionId = 'tilt' | 'extend' | 'modify';

interface Props {
  step: number;
  title: string;
  /** Shown in the title whether open or not, so each step's state reads at a glance */
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

/** One step of the editing accordion; the open step is the one the view edits with */
export function EditSection({ step, title, summary, open, onToggle, children }: Props) {
  return (
    <section className={open ? 'edit-section open' : 'edit-section'}>
      <button type="button" className="edit-section-title" aria-expanded={open} onClick={onToggle}>
        <span className="step">{step}</span>
        <span className="edit-section-name">{title}</span>
        <span className="edit-section-summary">{summary}</span>
        <span className="edit-section-chevron" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && <div className="edit-section-body">{children}</div>}
    </section>
  );
}
