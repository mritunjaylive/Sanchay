/**
 * lib/cn.ts — Class name merging utility.
 * Combines clsx for conditional classes and tailwind-merge for Tailwind deduplication.
 * Registers Sanchay's custom `.text-*` typography utilities in the `font-size` group
 * so `tailwind-merge` does not treat them as conflicting with `text-<color>` utilities.
 */
import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display',
            'hero',
            'title',
            'heading',
            'body',
            'label',
            'caption',
            'money-card',
            'money-hero',
          ],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
