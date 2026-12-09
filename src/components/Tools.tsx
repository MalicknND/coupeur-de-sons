import { IconMerge, IconScissors, IconSpeed, IconSplit } from './Icons';

const TOOLS = [
  { id: 'trim', Icon: IconScissors, label: 'Rogner', ready: true },
  { id: 'split', Icon: IconSplit, label: 'Diviser', ready: false },
  { id: 'merge', Icon: IconMerge, label: 'Fusionner', ready: false },
  { id: 'speed', Icon: IconSpeed, label: 'Vitesse', ready: false },
] as const;

export function Tools({ active }: { active: string }) {
  return (
    <div className="tools" role="tablist" aria-label="Outils">
      {TOOLS.map(({ id, Icon, label, ready }) => (
        <button
          key={id}
          className="tool"
          role="tab"
          aria-selected={id === active}
          disabled={!ready}
        >
          <Icon />
          {label}
          {!ready && <span className="soon">bientôt</span>}
        </button>
      ))}
    </div>
  );
}
