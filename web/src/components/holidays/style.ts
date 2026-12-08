import type { Category } from '@/lib/holidays'

/** Màu và nhãn của từng nhóm ngày lễ. Viết đủ tên class để Tailwind nhận ra. */
export const categoryStyle: Record<Category, { label: string; cell: string; dot: string; soft: string; hero: string }> = {
  tet: {
    label: 'Tết',
    cell: 'bg-red-500 text-white',
    dot: 'bg-red-500',
    soft: 'bg-red-500/10 text-red-700',
    hero: 'from-red-500/20 via-amber-400/10 to-transparent',
  },
  national: {
    label: 'Lễ quốc gia',
    cell: 'bg-sky-500 text-white',
    dot: 'bg-sky-500',
    soft: 'bg-sky-500/10 text-sky-700',
    hero: 'from-sky-500/20 via-indigo-400/10 to-transparent',
  },
  company: {
    label: 'Nghỉ công ty',
    cell: 'bg-violet-500 text-white',
    dot: 'bg-violet-500',
    soft: 'bg-violet-500/10 text-violet-700',
    hero: 'from-violet-500/20 via-fuchsia-400/10 to-transparent',
  },
  other: {
    label: 'Khác',
    cell: 'bg-emerald-500 text-white',
    dot: 'bg-emerald-500',
    soft: 'bg-emerald-500/10 text-emerald-700',
    hero: 'from-emerald-500/20 via-teal-400/10 to-transparent',
  },
}
