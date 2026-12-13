import type { User } from '@supabase/supabase-js'

export function extractUserFullName(user: Pick<User, 'user_metadata'> | null | undefined): string {
  const meta = user?.user_metadata
  if (!meta) return ''
  const raw = meta['full_name'] ?? meta['name'] ?? meta['display_name']
  return typeof raw === 'string' ? raw.trim() : ''
}
