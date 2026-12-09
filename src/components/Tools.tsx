const TOOLS = [
  { id: 'trim', glyph: '✂️', label: 'Rogner', ready: true },
  { id: 'split', glyph: '⎓', label: 'Diviser', ready: false },
  { id: 'merge', glyph: '⧺', label: 'Fusionner', ready: false },
  { id: 'speed', glyph: '⏩', label: 'Vitesse', ready: false },
] as const;

export function Tools({ active }: { active: string }) {
  return (
    <div className="tools" role="tablist" aria-label="Outils">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          className="tool"
          role="tab"
          aria-current={t.id === active}
          aria-selected={t.id === active}
          disabled={!t.ready}
          title={t.ready ? t.label : 'Bientôt disponible'}
        >
          <span className="g" aria-hidden="true">{t.glyph}</span>
          {t.label}
        </button>
      ))}
    </div>
  );
}
