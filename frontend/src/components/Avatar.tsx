interface AvatarProps {
  name: string;
  avatar?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'h-7 w-7 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-12 w-12 text-base',
};

const BG_PALETTE = [
  'bg-indigo-600 text-white',
  'bg-violet-600 text-white',
  'bg-sky-600 text-white',
  'bg-emerald-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function getColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return BG_PALETTE[Math.abs(hash) % BG_PALETTE.length];
}

export function Avatar({ name, avatar, size = 'md' }: AvatarProps) {
  const sizeClass = SIZE_CLASSES[size];

  if (avatar) {
    return (
      <img
        src={avatar}
        alt={name}
        className={`${sizeClass} rounded-full object-cover ring-2 ring-white shadow-xs shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${getColorClass(name)} rounded-full flex items-center justify-center font-semibold ring-2 ring-white shadow-xs shrink-0`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}
